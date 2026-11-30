import Groq from 'groq-sdk';
import type { Server, Socket } from 'socket.io';
import type { MeetingSummaryDto } from '@a-meet/contracts';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Room } from '../models/Room.js';
import { isRoomAdmin } from '../rooms/room-admin.js';
import { getUserRoom } from './room-manager.js';
import { getTranscriptSnapshot } from './transcript-manager.js';
import { socketRateLimiter } from './rate-limit.js';
import { summarizeMeeting } from '../transcription/meeting-summarizer.js';

// AI meeting notes over the shared transcript. Admin-triggered (model calls
// cost money), cached until the transcript changes, de-duplicated while a
// generation is in flight, and broadcast so everyone gets the same notes.

type Client = Parameters<typeof summarizeMeeting>[1]['client'];
type IoLike = Pick<Server, 'to'>;
type Ack = (response: unknown) => void;

let client: Client | null | undefined;
function getClient(): Client | null {
  if (client === undefined) {
    client = env.transcription.groqApiKey
      ? new Groq({ apiKey: env.transcription.groqApiKey }) as unknown as Client
      : null;
  }
  return client;
}
/** Test seam: inject a fake chat client (or null for "not configured"). */
export function setSummaryClientForTests(next: Client | null) { client = next; }

const summaries = new Map<string, MeetingSummaryDto>();
// Keyed by room; reused only by requests for the same transcript revision.
const inFlight = new Map<string, { revision: number; promise: Promise<MeetingSummaryDto> }>();

export function clearSummary(roomId: string) {
  summaries.delete(roomId);
  inFlight.delete(roomId);
}

export function emitSummarySnapshot(socket: Pick<Socket, 'emit'>, roomId: string) {
  const s = summaries.get(roomId);
  if (s) socket.emit('transcript-summary', s);
}

export function registerSummaryHandlers(io: IoLike, socket: Socket) {
  socket.on('transcript-summarize', socketRateLimiter.guard(socket, 'chat', 'transcript-summarize', async (...args: unknown[]) => {
    const maybeAck = args.at(-1);
    const ack: Ack = typeof maybeAck === 'function' ? maybeAck as Ack : () => {};
    const roomId = getUserRoom(socket.id);
    if (!roomId) return ack({ error: 'Join a room first' });
    const ai = getClient();
    if (!ai) return ack({ error: 'AI notes are not configured on this server' });

    const room = await Room.findOne({ roomId }).select('host admin title').lean()
      .then((r) => r as { title?: string } | null)
      .catch(() => null);
    if (!isRoomAdmin(room, socket.user.id)) return ack({ error: 'Only the meeting admin can generate AI notes' });

    const snapshot = getTranscriptSnapshot(roomId);
    const entries = snapshot.entries ?? [];
    const revision = snapshot.revision ?? entries.length;
    if (!entries.length) return ack({ error: 'Start the shared transcript first — notes are made from it' });

    // Keyed by transcript revision, not entry count: a correction keeps the
    // count, and so does new speech once the transcript hits its rolling cap.
    const cached = summaries.get(roomId);
    if (cached && cached.transcriptRevision === revision) return ack({ ok: true, summary: cached });

    const running = inFlight.get(roomId);
    let pending = running?.revision === revision ? running.promise : undefined;
    if (!pending) {
      const job = summarizeMeeting({ entries, title: room?.title || null }, { client: ai, model: env.transcription.summaryModel })
        .then((parsed) => {
          const dto: MeetingSummaryDto = {
            ...parsed,
            generatedAt: Date.now(),
            entryCount: entries.length,
            transcriptRevision: revision,
            generatedBy: socket.user.name,
          };
          // A slower generation for an older revision must not replace newer notes.
          const current = summaries.get(roomId);
          if (!current || (current.transcriptRevision ?? -1) <= revision) {
            summaries.set(roomId, dto);
            io.to(roomId).emit('transcript-summary', dto);
          }
          logger.info({ event: 'summary.generated', roomId, entries: entries.length, revision }, 'meeting notes generated');
          return dto;
        })
        .finally(() => { if (inFlight.get(roomId)?.promise === job) inFlight.delete(roomId); });
      inFlight.set(roomId, { revision, promise: job });
      pending = job;
    }
    try {
      return ack({ ok: true, summary: await pending });
    } catch (err) {
      logger.warn({ event: 'summary.failed', roomId, err: err instanceof Error ? err.message : String(err) }, 'meeting notes failed');
      return ack({ error: "Couldn't generate notes right now — try again" });
    }
  }));
}
