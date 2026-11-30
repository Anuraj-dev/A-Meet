import { addUser, removeUser, getRoomUsers, isUserInRoom, getUserRoom, getRoomStartedAt, getRoomSockets } from './room-manager.js';
import { registerWebrtcHandlers } from './webrtc.js';
import { registerSfuHandlers, releaseSfuPeer } from './sfu-handlers.js';
import { emitSummarySnapshot, registerSummaryHandlers } from './summary-handlers.js';
import { emitAccessSnapshot, handleAccessDisconnect, registerAccessHandlers } from './access-handlers.js';
import { parseRoomCode, prepareAdmission } from '../rooms/meeting-admission.js';
import { emitBreakoutSnapshot, refreshBreakoutOverview, registerBreakoutHandlers } from './breakout-handlers.js';
import { recordJoin, recordLeave } from '../rooms/attendance.js';
import { getPinned, pinMessage, recordMessage, toggleReaction } from './chat-extras.js';
import { getPolicy } from '../rooms/room-policy.js';
import {
  applyHeldRecording, cancelCollabExpiry, emitCollabSnapshot, forgetHeldRecording, handleCollabSocketLeft,
  registerCollabHandlers, scheduleCollabExpiry,
} from './collab-handlers.js';
import { Room } from '../models/Room.js';
import { isRoomAdmin } from '../rooms/room-admin.js';
import {
  cancelTranscriptExpiry,
  getTranscriptSnapshot,
  scheduleTranscriptExpiry,
  startTranscript,
  stopTranscript,
} from './transcript-manager.js';
import {
  sendContributorAudio,
  startContributor,
  stopContributor,
  stopRoomContributors,
  transcriptionConfigured,
} from '../transcription/meeting-transcription.js';
import { logger } from '../config/logger.js';
import { chatMessageTokenCost, chatPayloadByteLength, socketRateLimiter } from './rate-limit.js';
import type { Server } from 'socket.io';
import { randomUUID } from 'node:crypto';

const MAX_CHAT_MESSAGE_LENGTH = 16_000;
const MAX_CHAT_MESSAGE_BYTES = 64 * 1024;

function chatTextFromPayload(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const { text } = payload as { text?: unknown };
  return typeof text === 'string' ? text : undefined;
}

// A dropped connection (network blip, reload, server restart) makes Socket.IO
// reconnect with a brand-new socket: the old socket fires `disconnect` (→
// user-left) and a moment later the new one fires `join-room` (→ user-joined).
// Emitting both would spam every peer's chat log + join chime on a transient blip.
// So an *unexpected* disconnect DEFERS the leave by a short grace window keyed by
// roomId+userId; if the same user rejoins within it we cancel the leave and
// suppress the paired join, so peers see nothing.
//
// An *intentional* leave (the "Leave call" button) is different: the client emits
// `leave-room` first, so we remove them and notify peers immediately — no lag. The
// grace window is purely the fallback for drops the client couldn't announce
// (reload, tab close, crash, network loss). Multi-tab overlap is handled
// separately by isUserInRoom — only the user's last socket ever leaves.
const LEAVE_GRACE_MS = 4000;
const pendingLeaves = new Map<string, ReturnType<typeof setTimeout>>(); // `${roomId}::${userId}` → timeout handle
const leaveKey = (roomId: string, userId: string) => `${roomId}::${userId}`;

export function registerHandlers(io: Server) {
  io.on('connection', (socket) => {
    logger.debug({ event: 'socket.connected', socketId: socket.id, userId: socket.user?.id }, 'socket connected');

    // Mesh relay (M2/M3) stays registered for reference but is dormant — the
    // client now drives the SFU path (M4) instead.
    registerWebrtcHandlers(io, socket);
    registerSfuHandlers(io, socket, { leaveMeeting: () => leaveMeeting() });
    registerCollabHandlers(io, socket);
    registerSummaryHandlers(io, socket);
    registerAccessHandlers(io, socket);
    registerBreakoutHandlers(io, socket);

    socket.on('join-room', socketRateLimiter.guard(socket, 'signaling', 'join-room', async (rawRoomId: unknown) => {
      // Only a real meeting code ever becomes a Socket.IO room name: socket ids
      // are private room names too, and joining one would leak that socket's
      // DMs and targeted events.
      const roomId = parseRoomCode(rawRoomId);
      if (!roomId) return;
      // The meeting must exist and be active (an ended meeting's transcript,
      // notes and pins stay retained for a while), and a locked meeting or a
      // breakout admits only through the shared admission check.
      let verdict;
      try {
        verdict = (await prepareAdmission(roomId, socket.user.id)).check();
      } catch (err) {
        logger.warn({ event: 'room.joinLookupFailed', roomId, err: err instanceof Error ? err.message : String(err) }, 'room lookup failed on join');
        socket.emit('join-denied', { reason: 'unavailable' });
        return;
      }
      if (socket.disconnected) return;
      if (!verdict.ok) {
        socket.emit('join-denied', { reason: verdict.reason });
        return;
      }
      joinRoom(roomId);
    }));

    function joinRoom(roomId: string) {
      // One meeting per socket: joining another (a breakout, the main room on
      // return, a new code) fully leaves the current one first. Decided here,
      // after admission's await, against where the socket is right now.
      const current = getUserRoom(socket.id);
      if (current && current !== roomId) leaveMeeting();

      // Cancel any pending leave for this user — a reconnect within the grace
      // window means they never really left, so neither leave nor join is sent.
      const key = leaveKey(roomId, socket.user.id);
      const rejoinedInGrace = pendingLeaves.has(key);
      if (rejoinedInGrace) {
        clearTimeout(pendingLeaves.get(key));
        pendingLeaves.delete(key);
      }

      const alreadyPresent = isUserInRoom(roomId, socket.user.id);
      socket.join(roomId);
      addUser(roomId, socket.id, socket.user);
      recordJoin(roomId, socket.user);
      cancelTranscriptExpiry(roomId);
      cancelCollabExpiry(roomId);

      logger.info({ event: 'room.joined', roomId, socketId: socket.id, userId: socket.user?.id }, 'user joined room');

      socket.emit('room-users', getRoomUsers(roomId));
      socket.emit('transcript-snapshot', {
        ...getTranscriptSnapshot(roomId),
        configured: transcriptionConfigured(),
      });
      emitCollabSnapshot(socket, roomId);
      applyHeldRecording(io, socket, roomId);
      emitSummarySnapshot(socket, roomId);
      const pinnedMessage = getPinned(roomId);
      if (pinnedMessage) socket.emit('chat-pinned', pinnedMessage);
      void emitAccessSnapshot(socket, roomId);
      void emitBreakoutSnapshot(socket, roomId);
      refreshBreakoutOverview(io, roomId);
      socket.emit('meeting-clock', { startedAt: getRoomStartedAt(roomId) ?? Date.now() });
      if (!alreadyPresent && !rejoinedInGrace) {
        // Tag the join with the socketId so peers can target this socket for host
        // moderation even with the SFU media path off (matches getRoomUsers).
        socket.to(roomId).emit('user-joined', { ...socket.user, socketId: socket.id });
      } else if (rejoinedInGrace) {
        // A grace-window reconnect gets a FRESH socket id, but user-joined is
        // suppressed (no "rejoined" spam). Push peers an updated roster so their
        // moderation targets follow the live socket — otherwise a host removing a
        // just-reconnected peer would target the dropped socket (and the
        // same-room guard would reject it).
        socket.to(roomId).emit('room-users', getRoomUsers(roomId));
      }
    }

    // Intentional leave, now: drop the socket and tell peers right away — no
    // grace window. Also used when the socket moves to another meeting.
    function leaveMeeting() {
      releaseSfuPeer(socket);
      const result = removeUser(socket.id);
      if (!result) return;
      const { roomId, user } = result;
      const key = leaveKey(roomId, user.id);
      clearTimeout(pendingLeaves.get(key));
      pendingLeaves.delete(key);
      socket.leave(roomId);
      handleCollabSocketLeft(io, roomId, socket.id);
      refreshBreakoutOverview(io, roomId);
      logger.info({ event: 'room.left', roomId, socketId: socket.id, userId: user?.id }, 'user left room');
      if (!isUserInRoom(roomId, user.id)) {
        socket.to(roomId).emit('user-left', user);
        recordLeave(roomId, user.id);
      }
      void stopContributor(socket.id);
      if (getRoomUsers(roomId).length === 0) { scheduleTranscriptExpiry(roomId); scheduleCollabExpiry(roomId); }
    }

    // The "Leave call" button emits this just before disconnecting; the
    // `disconnect` that follows no-ops (already removed).
    socket.on('leave-room', () => leaveMeeting());

    socket.on('chat-message', socketRateLimiter.guard(socket, 'chat', 'chat-message', (...args: unknown[]) => {
      const payload = args[0];
      const text = chatTextFromPayload(payload);
      const maybeCallback = args.at(-1);
      const callback = typeof maybeCallback === 'function'
        ? maybeCallback as (response: unknown) => void
        : undefined;
      const roomId = getUserRoom(socket.id);
      if (!roomId) {
        return callback?.({ ok: false, code: 'NOT_IN_ROOM', message: 'Join a room before sending a message.' });
      }
      if (typeof text !== 'string' || !text.trim()) {
        return callback?.({ ok: false, code: 'EMPTY_MESSAGE', message: 'Enter a message before sending.' });
      }
      const payloadBytes = chatPayloadByteLength(payload);
      if (text.length > MAX_CHAT_MESSAGE_LENGTH || payloadBytes === null || payloadBytes > MAX_CHAT_MESSAGE_BYTES) {
        return callback?.({
          ok: false,
          code: 'MESSAGE_TOO_LONG',
          message: `Messages can be at most ${MAX_CHAT_MESSAGE_LENGTH.toLocaleString()} characters.`,
          maxLength: MAX_CHAT_MESSAGE_LENGTH,
        });
      }

      // Host controls: chat may be turned off for everyone but the admin.
      if (!getPolicy(roomId).allowChat) {
        void Room.findOne({ roomId }).select('host admin').lean()
          .then((room) => isRoomAdmin(room, socket.user.id))
          .catch(() => false)
          .then((admin) => {
            if (admin) deliverChat(roomId, payload, text, callback);
            else callback?.({ ok: false, code: 'CHAT_DISABLED', message: 'The host has turned off chat.' });
          });
        return undefined;
      }
      return deliverChat(roomId, payload, text, callback);
    }, {
      cost: (payload: unknown) => chatMessageTokenCost(payload),
      rateLimitAck: (retryAfterMs) => ({
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Rate limit exceeded — slow down and try again.',
        retryAfterMs,
      }),
    }));

    function deliverChat(roomId: string, payload: unknown, text: string, callback?: (response: unknown) => void) {
      const messageId = randomUUID();
      const to = (payload as { to?: unknown }).to;
      if (typeof to === 'string' && to) {
        // Private message: only the sender's and the recipient's sockets (all tabs).
        const sockets = getRoomSockets(roomId);
        const recipient = sockets.find(([, u]) => u.id === to)?.[1];
        if (!recipient || recipient.id === socket.user.id) {
          return callback?.({ ok: false, code: 'RECIPIENT_NOT_FOUND', message: 'That person is no longer in the meeting.' });
        }
        const message = {
          id: messageId, kind: 'text' as const, sender: socket.user, text, sentAt: Date.now(),
          to: { id: recipient.id, name: recipient.name },
        };
        recordMessage(roomId, message, [socket.user.id, recipient.id]);
        for (const [sid, u] of sockets) {
          if (u.id === socket.user.id || u.id === recipient.id) io.to(sid).emit('chat-message', message);
        }
        return callback?.({ ok: true, messageId });
      }
      const message = {
        id: messageId,
        kind: 'text' as const,
        sender: socket.user,
        text,
        sentAt: Date.now(),
      };
      recordMessage(roomId, message, null);
      io.to(roomId).emit('chat-message', message);
      return callback?.({ ok: true, messageId });
    }

    socket.on('chat-react', socketRateLimiter.guard(socket, 'chat', 'chat-react', (payload: unknown) => {
      const roomId = getUserRoom(socket.id);
      if (!roomId || !payload || typeof payload !== 'object') return;
      const { messageId, emoji } = payload as { messageId?: unknown; emoji?: unknown };
      const result = toggleReaction(roomId, socket.user, messageId, emoji);
      if ('error' in result) return;
      const event = { messageId: messageId as string, reactions: result.reactions };
      if (!result.audience) { io.to(roomId).emit('chat-reactions', event); return; }
      for (const [sid, u] of getRoomSockets(roomId)) {
        if (result.audience.includes(u.id)) io.to(sid).emit('chat-reactions', event);
      }
    }));

    socket.on('chat-pin', socketRateLimiter.guard(socket, 'chat', 'chat-pin', async (...args: unknown[]) => {
      const maybeAck = args.at(-1);
      const ack = typeof maybeAck === 'function' ? maybeAck as (r: unknown) => void : () => {};
      const roomId = getUserRoom(socket.id);
      if (!roomId) return ack({ error: 'Join the meeting first' });
      try {
        const room = await Room.findOne({ roomId }).select('host admin').lean();
        if (!isRoomAdmin(room, socket.user.id)) return ack({ error: 'Only the meeting admin can pin messages' });
      } catch { return ack({ error: 'Could not pin right now' }); }
      const { messageId } = (args[0] ?? {}) as { messageId?: unknown };
      const result = pinMessage(roomId, messageId ?? null);
      if ('error' in result) return ack(result);
      io.to(roomId).emit('chat-pinned', result.pinned);
      return ack({ ok: true });
    }));

    // Shared transcription is host-controlled and server-authoritative. Clients
    // recognize only their own microphone; the server supplies identity, ordering
    // and timestamps, then broadcasts one canonical transcript to the room.
    socket.on('transcript-start', async (_payload, callback) => {
      const roomId = getUserRoom(socket.id);
      if (!roomId) return callback?.({ error: 'Not in a room' });
      if (!transcriptionConfigured()) return callback?.({ error: 'Transcription providers are not configured' });
      try {
        const room = await Room.findOne({ roomId }).select('host admin').lean();
        if (!isRoomAdmin(room, socket.user.id)) {
          return callback?.({ error: 'Only the meeting admin can start the transcript' });
        }
        const state = startTranscript(roomId, socket.user);
        io.to(roomId).emit('transcript-state', state);
        logger.info({ event: 'transcript.started', roomId, userId: socket.user.id }, 'shared transcript started');
        return callback?.({ ok: true, state });
      } catch (err) {
        return callback?.({ error: err instanceof Error ? err.message : 'Failed to start transcript' });
      }
    });

    socket.on('transcript-stop', async (_payload, callback) => {
      const roomId = getUserRoom(socket.id);
      if (!roomId) return callback?.({ error: 'Not in a room' });
      try {
        const room = await Room.findOne({ roomId }).select('host admin').lean();
        if (!isRoomAdmin(room, socket.user.id)) {
          return callback?.({ error: 'Only the meeting admin can stop the transcript' });
        }
        await stopRoomContributors(roomId);
        const state = stopTranscript(roomId);
        io.to(roomId).emit('transcript-state', state);
        logger.info({ event: 'transcript.stopped', roomId, userId: socket.user.id }, 'shared transcript stopped');
        return callback?.({ ok: true, state });
      } catch (err) {
        return callback?.({ error: err instanceof Error ? err.message : 'Failed to stop transcript' });
      }
    });

    socket.on('transcript-contributor-start', async (_payload, callback) => {
      const roomId = getUserRoom(socket.id);
      if (!roomId) return callback?.({ error: 'Not in a room' });
      if (!getTranscriptSnapshot(roomId).active) return callback?.({ error: 'Transcript is not active' });
      try {
        await startContributor({ io, socket, roomId });
        return callback?.({ ok: true });
      } catch (error) {
        logger.warn({ event: 'transcript.contributorFailed', roomId, userId: socket.user.id, err: error instanceof Error ? error.message : String(error) }, 'could not start transcription contributor');
        return callback?.({ error: 'Could not connect to the transcription provider' });
      }
    });

    socket.on('transcript-audio', (audio) => {
      if (!audio || !sendContributorAudio(socket.id, audio)) return;
    });

    socket.on('transcript-contributor-stop', () => {
      void stopContributor(socket.id);
    });

    socket.on('disconnect', () => {
      void stopContributor(socket.id);
      handleAccessDisconnect(io, socket.id);
      forgetHeldRecording(socket.id);
      logger.debug({ event: 'socket.disconnected', socketId: socket.id, userId: socket.user?.id }, 'socket disconnected');
      const result = removeUser(socket.id);
      if (!result) return;
      const { roomId, user } = result;
      handleCollabSocketLeft(io, roomId, socket.id);
      refreshBreakoutOverview(io, roomId);
      // Another socket for the same user (a second tab) is still here — nothing left.
      if (isUserInRoom(roomId, user.id)) return;

      // Defer the leave: if the user reconnects within the grace window, join-room
      // cancels this timer. Re-check presence when it fires (they may be back on a
      // socket that, defensively, didn't clear the timer). io.to() rather than
      // socket.to() since this socket is already gone.
      const key = leaveKey(roomId, user.id);
      clearTimeout(pendingLeaves.get(key));
      pendingLeaves.set(key, setTimeout(() => {
        pendingLeaves.delete(key);
        if (!isUserInRoom(roomId, user.id)) {
          io.to(roomId).emit('user-left', user);
          recordLeave(roomId, user.id);
        }
        if (getRoomUsers(roomId).length === 0) { scheduleTranscriptExpiry(roomId); scheduleCollabExpiry(roomId); }
      }, LEAVE_GRACE_MS));
    });
  });
}
