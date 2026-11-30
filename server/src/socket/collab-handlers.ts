import type { Server, Socket } from 'socket.io';
import { Room } from '../models/Room.js';
import { isRoomAdmin } from '../rooms/room-admin.js';
import { logger } from '../config/logger.js';
import { getRoomSockets, getUserRoom } from './room-manager.js';
import { socketRateLimiter } from './rate-limit.js';
import { clearSummary } from './summary-handlers.js';
import { clearAccess } from '../rooms/room-access.js';
import { clearAttendance } from '../rooms/attendance.js';
import { clearChatExtras } from './chat-extras.js';
import { clearPolicy } from '../rooms/room-policy.js';
import {
  clearPolls, closePoll, createPoll, listPolls, pollForUser, votePoll, type Poll,
} from './poll-manager.js';
import {
  askQuestion, clearQuestions, deleteQuestion, listQuestions, questionForUser,
  setAnswered, setPinned, toggleUpvote, type Question,
} from './qa-manager.js';
import {
  appendStroke, clearBoard, closeBoard, getBoard, openBoard, resetBoard, undoLast,
} from './whiteboard-manager.js';

// Polls and audience Q&A. Every broadcast is tailored per recipient socket
// (myVote / upvotedByMe / mine), so private state never leaks to peers.

type Ack = (response: unknown) => void;
type IoLike = Pick<Server, 'to'>;

async function isAdmin(roomId: string, userId: string) {
  try {
    const room = await Room.findOne({ roomId }).select('host admin').lean();
    return isRoomAdmin(room, userId);
  } catch (err) {
    logger.warn({ event: 'collab.adminCheckFailed', roomId, err: err instanceof Error ? err.message : String(err) }, 'admin lookup failed');
    return false;
  }
}

function fanOutPoll(io: IoLike, roomId: string, poll: Poll) {
  for (const [socketId, user] of getRoomSockets(roomId)) {
    io.to(socketId).emit('poll-update', pollForUser(poll, user.id));
  }
}

function fanOutQuestion(io: IoLike, roomId: string, q: Question) {
  for (const [socketId, user] of getRoomSockets(roomId)) {
    io.to(socketId).emit('qa-update', questionForUser(q, user.id));
  }
}

// roomId → socketId → recorder identity
const recorders = new Map<string, Map<string, { id: string; name: string }>>();

function recordersPayload(roomId: string) {
  // One entry per person even if they record from two tabs.
  const byUser = new Map<string, { id: string; name: string }>();
  for (const r of recorders.get(roomId)?.values() ?? []) byUser.set(r.id, r);
  return { recorders: [...byUser.values()] };
}

/** Call when a socket leaves its room (intentional leave or disconnect). */
export function handleCollabSocketLeft(io: IoLike, roomId: string, socketId: string) {
  const room = recorders.get(roomId);
  if (!room?.delete(socketId)) return;
  if (!room.size) recorders.delete(roomId);
  io.to(roomId).emit('recording-update', recordersPayload(roomId));
}

function setRecording(io: IoLike, socket: Pick<Socket, 'id' | 'user'>, roomId: string, recording: boolean) {
  const room = recorders.get(roomId) ?? new Map();
  if (recording) room.set(socket.id, { id: socket.user.id, name: socket.user.name });
  else room.delete(socket.id);
  if (room.size) recorders.set(roomId, room); else recorders.delete(roomId);
  io.to(roomId).emit('recording-update', recordersPayload(roomId));
  logger.info({ event: recording ? 'recording.started' : 'recording.stopped', roomId, userId: socket.user.id }, 'local recording state');
}

// socketId → recording state announced before the socket had joined a meeting.
const heldRecording = new Map<string, boolean>();

/** The socket just joined `roomId`: apply a recording state it announced earlier. */
export function applyHeldRecording(io: IoLike, socket: Pick<Socket, 'id' | 'user'>, roomId: string) {
  const recording = heldRecording.get(socket.id);
  if (recording === undefined) return;
  heldRecording.delete(socket.id);
  setRecording(io, socket, roomId, recording);
}

export function forgetHeldRecording(socketId: string) {
  heldRecording.delete(socketId);
}

export function emitCollabSnapshot(socket: Pick<Socket, 'emit' | 'user'>, roomId: string) {
  socket.emit('poll-snapshot', listPolls(roomId).map((p) => pollForUser(p, socket.user.id)));
  socket.emit('qa-snapshot', listQuestions(roomId).map((q) => questionForUser(q, socket.user.id)));
  socket.emit('wb-snapshot', getBoard(roomId));
  socket.emit('recording-update', recordersPayload(roomId));
}

export function clearCollabState(roomId: string) {
  clearPolls(roomId);
  clearQuestions(roomId);
  resetBoard(roomId);
  recorders.delete(roomId);
  clearSummary(roomId);
  clearAccess(roomId);
  clearAttendance(roomId);
  clearChatExtras(roomId);
  clearPolicy(roomId);
}

export function registerCollabHandlers(io: IoLike, socket: Socket) {
  // Wrap: resolve room, rate-limit on the human-paced `chat` bucket, normalize ack.
  const on = (event: string, fn: (roomId: string, payload: unknown, ack: Ack) => unknown, bucket = 'chat') => {
    socket.on(event, socketRateLimiter.guard(socket, bucket, event, (...args: unknown[]) => {
      const maybeAck = args.at(-1);
      const ack: Ack = typeof maybeAck === 'function' ? maybeAck as Ack : () => {};
      const roomId = getUserRoom(socket.id);
      if (!roomId) return ack({ error: 'Join a room first' });
      return Promise.resolve(fn(roomId, args[0], ack)).catch((err) => {
        logger.warn({ event: 'collab.handlerFailed', socketEvent: event, roomId, err: err instanceof Error ? err.message : String(err) }, 'collab handler failed');
        ack({ error: 'Something went wrong' });
      });
    }));
  };

  const pollAck = (io2: IoLike, roomId: string, ack: Ack, result: { poll?: Poll; error?: string }) => {
    if (!result.poll) return ack({ error: result.error });
    fanOutPoll(io2, roomId, result.poll);
    return ack({ ok: true, poll: pollForUser(result.poll, socket.user.id) });
  };

  on('poll-create', (roomId, payload, ack) => {
    const result = createPoll(roomId, socket.user, payload);
    if (result.poll) logger.info({ event: 'poll.created', roomId, userId: socket.user.id }, 'poll created');
    return pollAck(io, roomId, ack, result);
  });

  on('poll-vote', (roomId, payload, ack) => pollAck(io, roomId, ack, votePoll(roomId, socket.user, payload)));

  on('poll-close', async (roomId, payload, ack) => {
    const { pollId } = (payload ?? {}) as { pollId?: unknown };
    return pollAck(io, roomId, ack, closePoll(roomId, socket.user, pollId, await isAdmin(roomId, socket.user.id)));
  });

  const questionAck = (roomId: string, ack: Ack, result: { question?: Question; error?: string; unpinned?: Question[] }) => {
    if (!result.question) return ack({ error: result.error });
    for (const other of result.unpinned ?? []) fanOutQuestion(io, roomId, other);
    fanOutQuestion(io, roomId, result.question);
    return ack({ ok: true, question: questionForUser(result.question, socket.user.id) });
  };

  on('qa-ask', (roomId, payload, ack) => questionAck(roomId, ack, askQuestion(roomId, socket.user, payload)));

  on('qa-upvote', (roomId, payload, ack) => {
    const { id } = (payload ?? {}) as { id?: unknown };
    return questionAck(roomId, ack, toggleUpvote(roomId, socket.user, id));
  });

  on('qa-answer', async (roomId, payload, ack) => {
    const { id, answered } = (payload ?? {}) as { id?: unknown; answered?: unknown };
    return questionAck(roomId, ack, setAnswered(roomId, id, answered, await isAdmin(roomId, socket.user.id)));
  });

  on('qa-pin', async (roomId, payload, ack) => {
    const { id, pinned } = (payload ?? {}) as { id?: unknown; pinned?: unknown };
    return questionAck(roomId, ack, setPinned(roomId, id, pinned, await isAdmin(roomId, socket.user.id)));
  });

  on('qa-delete', async (roomId, payload, ack) => {
    const { id } = (payload ?? {}) as { id?: unknown };
    const result = deleteQuestion(roomId, socket.user, id, await isAdmin(roomId, socket.user.id));
    if ('error' in result) return ack(result);
    io.to(roomId).emit('qa-removed', { id: id as string });
    return ack({ ok: true });
  });

  // Not through `on`: a client may announce its recording before its join has
  // landed (e.g. right after moving meetings). Hold it and apply it on join
  // instead of dropping it.
  socket.on('recording-state', socketRateLimiter.guard(socket, 'chat', 'recording-state', (...args: unknown[]) => {
    const maybeAck = args.at(-1);
    const ack: Ack = typeof maybeAck === 'function' ? maybeAck as Ack : () => {};
    const recording = Boolean((args[0] as { recording?: unknown } | undefined)?.recording);
    const roomId = getUserRoom(socket.id);
    if (!roomId) {
      heldRecording.set(socket.id, recording);
      return ack({ ok: true, held: true });
    }
    heldRecording.delete(socket.id);
    setRecording(io, socket, roomId, recording);
    return ack({ ok: true });
  }));

  // ---- Whiteboard ----
  const canManageBoard = async (roomId: string) =>
    getBoard(roomId).state.openedBy?.id === socket.user.id || isAdmin(roomId, socket.user.id);

  on('wb-open', (roomId, _payload, ack) => {
    io.to(roomId).emit('wb-state', openBoard(roomId, socket.user));
    return ack({ ok: true });
  });

  on('wb-close', async (roomId, _payload, ack) => {
    if (!(await canManageBoard(roomId))) return ack({ error: 'Only whoever opened the whiteboard or the meeting admin can close it for everyone' });
    io.to(roomId).emit('wb-state', closeBoard(roomId));
    return ack({ ok: true });
  });

  // High-frequency (~20/s while drawing): signaling bucket, no ack, relay to peers only.
  on('wb-draw', (roomId, payload) => {
    const result = appendStroke(roomId, socket.user, payload);
    if (result.chunk) socket.to(roomId).emit('wb-draw', result.chunk);
  }, 'signaling');

  on('wb-undo', (roomId, _payload, ack) => {
    const ids = undoLast(roomId, socket.user);
    if (ids.length) io.to(roomId).emit('wb-remove', { ids });
    return ack({ ok: true });
  });

  on('wb-clear', async (roomId, _payload, ack) => {
    if (!(await canManageBoard(roomId))) return ack({ error: 'Only whoever opened the whiteboard or the meeting admin can clear it' });
    clearBoard(roomId);
    io.to(roomId).emit('wb-clear', { by: socket.user.name });
    return ack({ ok: true });
  });
}

// Same lifetime as the shared transcript: kept for 6h after the room empties so
// a quick "everyone dropped and came back" doesn't lose results.
const COLLAB_EXPIRY_MS = 6 * 60 * 60 * 1000;
const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function cancelCollabExpiry(roomId: string) {
  clearTimeout(expiryTimers.get(roomId));
  expiryTimers.delete(roomId);
}

export function scheduleCollabExpiry(roomId: string, delay = COLLAB_EXPIRY_MS) {
  cancelCollabExpiry(roomId);
  const timer = setTimeout(() => {
    clearCollabState(roomId);
    expiryTimers.delete(roomId);
  }, delay);
  timer.unref?.();
  expiryTimers.set(roomId, timer);
}
