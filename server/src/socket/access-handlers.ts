import type { Server, Socket } from 'socket.io';
import { Room } from '../models/Room.js';
import { isRoomAdmin } from '../rooms/room-admin.js';
import { logger } from '../config/logger.js';
import { getRoomSockets, getRoomUsers, getUserRoom } from './room-manager.js';
import { socketRateLimiter } from './rate-limit.js';
import {
  addKnock, admit, canEnter, findKnock, isLocked, listKnocks, removeKnock, setLocked,
} from '../rooms/room-access.js';
import { attendanceReport } from '../rooms/attendance.js';
import { getPolicy, updatePolicy } from '../rooms/room-policy.js';
import { getBreakouts } from '../rooms/breakout-manager.js';
import { ROOM_CODE } from '../rooms/meeting-admission.js';

// Meeting lock + knock-to-join ("ask to join"), Meet-style. Enforced at
// join-room and at the SFU entry point (rooms/meeting-admission), so skipping
// the lobby UI gains nothing.

type IoLike = Pick<Server, 'to'>;
type Ack = (response: unknown) => void;

async function loadRoom(roomId: string) {
  try {
    return await Room.findOne({ roomId }).select('host admin active').lean();
  } catch (err) {
    logger.warn({ event: 'access.roomLookupFailed', roomId, err: err instanceof Error ? err.message : String(err) }, 'room lookup failed');
    return null;
  }
}

/**
 * Who a lock must keep admitted: everyone present, plus everyone out in this
 * meeting's breakout rooms (present there or assigned) — they return here when
 * the breakouts close, after the session (and its roster) is already gone.
 */
function admittedOnLock(roomId: string): string[] {
  const ids = new Set(getRoomUsers(roomId).map((u) => u.id));
  const session = getBreakouts(roomId);
  if (session) {
    Object.keys(session.assignments).forEach((id) => ids.add(id));
    for (const r of session.rooms) getRoomUsers(r.roomId).forEach((u) => ids.add(u.id));
  }
  return [...ids];
}

async function notifyAdmins(io: IoLike, roomId: string) {
  const room = await loadRoom(roomId);
  const knocks = listKnocks(roomId);
  for (const [socketId, user] of getRoomSockets(roomId)) {
    if (isRoomAdmin(room, user.id)) io.to(socketId).emit('knock-pending', knocks);
  }
}

export async function emitAccessSnapshot(socket: Pick<Socket, 'emit' | 'user'>, roomId: string) {
  socket.emit('room-lock-state', { locked: isLocked(roomId) });
  socket.emit('room-policy', getPolicy(roomId));
  if (!listKnocks(roomId).length) return;
  if (isRoomAdmin(await loadRoom(roomId), socket.user.id)) socket.emit('knock-pending', listKnocks(roomId));
}

/** A socket went away: drop any knock it had pending. */
export function handleAccessDisconnect(io: IoLike, socketId: string) {
  const roomId = removeKnock(socketId);
  if (roomId) void notifyAdmins(io, roomId);
}

export function registerAccessHandlers(io: IoLike, socket: Socket) {
  // Bumped by every knock and by knock-cancel: a knock whose room lookup sees a
  // different value was superseded or cancelled meanwhile.
  let knockAttempt = 0;
  const on = (event: string, fn: (payload: unknown, ack: Ack) => unknown) => {
    socket.on(event, socketRateLimiter.guard(socket, 'chat', event, (...args: unknown[]) => {
      const maybeAck = args.at(-1);
      const ack: Ack = typeof maybeAck === 'function' ? maybeAck as Ack : () => {};
      return Promise.resolve(fn(args[0], ack)).catch((err) => {
        logger.warn({ event: 'access.handlerFailed', socketEvent: event, err: err instanceof Error ? err.message : String(err) }, 'access handler failed');
        ack({ error: 'Something went wrong' });
      });
    }));
  };

  on('room-lock', async (payload, ack) => {
    const roomId = getUserRoom(socket.id);
    if (!roomId) return ack({ error: 'Join the meeting first' });
    if (!isRoomAdmin(await loadRoom(roomId), socket.user.id)) return ack({ error: 'Only the meeting admin can lock the meeting' });
    const locked = Boolean((payload as { locked?: unknown } | undefined)?.locked);
    setLocked(roomId, locked, admittedOnLock(roomId));
    io.to(roomId).emit('room-lock-state', { locked });
    logger.info({ event: locked ? 'room.locked' : 'room.unlocked', roomId, userId: socket.user.id }, 'meeting lock changed');
    // Unlocking lets everyone waiting straight in.
    if (!locked) {
      for (const k of listKnocks(roomId)) {
        removeKnock(k.socketId);
        io.to(k.socketId).emit('knock-result', { admitted: true, roomId, requestId: k.requestId });
      }
      await notifyAdmins(io, roomId);
    }
    return ack({ ok: true });
  });

  on('knock', async (payload, ack) => {
    const roomId = (payload as { roomId?: unknown } | undefined)?.roomId;
    if (typeof roomId !== 'string' || !ROOM_CODE.test(roomId)) return ack({ error: 'Invalid meeting code' });
    const attempt = ++knockAttempt;
    const room = await loadRoom(roomId);
    // The lookup awaited: a socket that left (its disconnect cleanup has
    // already run) or cancelled meanwhile must not leave a knock behind.
    if (socket.disconnected) return ack({ error: 'Disconnected' });
    if (attempt !== knockAttempt) return ack({ error: 'Request cancelled' });
    if (!room) return ack({ error: 'Meeting not found' });
    if (room.active === false) return ack({ error: 'Meeting has ended' });
    if (canEnter(roomId, socket.user.id, isRoomAdmin(room, socket.user.id))) return ack({ ok: true, status: 'admitted' });
    const previous = addKnock(roomId, socket.id, socket.user);
    const requestId = findKnock(socket.id)!.requestId;
    // Acknowledge before the admin lookups: an unlock during them sends a
    // knock-result the guest can only match once it knows its request id.
    ack({ ok: true, status: 'waiting', requestId });
    logger.info({ event: 'room.knock', roomId, userId: socket.user.id }, 'asked to join a locked meeting');
    if (previous && previous !== roomId) await notifyAdmins(io, previous);
    await notifyAdmins(io, roomId);
  });

  on('room-policy-set', async (payload, ack) => {
    const roomId = getUserRoom(socket.id);
    if (!roomId) return ack({ error: 'Join the meeting first' });
    if (!isRoomAdmin(await loadRoom(roomId), socket.user.id)) return ack({ error: 'Only the meeting admin can change host controls' });
    const policy = updatePolicy(roomId, payload);
    io.to(roomId).emit('room-policy', policy);
    logger.info({ event: 'room.policy', roomId, userId: socket.user.id, policy }, 'host controls changed');
    return ack({ ok: true, policy });
  });

  on('attendance-report', async (_payload, ack) => {
    const roomId = getUserRoom(socket.id);
    if (!roomId) return ack({ error: 'Join the meeting first' });
    if (!isRoomAdmin(await loadRoom(roomId), socket.user.id)) return ack({ error: 'Only the meeting admin can download attendance' });
    return ack({ ok: true, rows: attendanceReport(roomId) });
  });

  // Without a request id: withdraw everything, including a knock still in its
  // room lookup. With one: withdraw only that request, so a stale cancel can't
  // remove a newer knock.
  socket.on('knock-cancel', (payload?: unknown) => {
    const requestId = (payload as { requestId?: unknown } | undefined)?.requestId;
    if (typeof requestId === 'string') {
      if (findKnock(socket.id)?.requestId === requestId) handleAccessDisconnect(io, socket.id);
      return;
    }
    knockAttempt += 1;
    handleAccessDisconnect(io, socket.id);
  });

  on('knock-respond', async (payload, ack) => {
    const { socketId, requestId, admit: allow } = (payload ?? {}) as { socketId?: unknown; requestId?: unknown; admit?: unknown };
    if (typeof socketId !== 'string' || typeof requestId !== 'string') return ack({ error: 'Invalid request' });
    // Answer only the request the admin saw, never a later one from the same socket.
    const knock = findKnock(socketId);
    if (!knock || knock.requestId !== requestId) return ack({ error: 'That request is no longer waiting' });
    if (getUserRoom(socket.id) !== knock.roomId || !isRoomAdmin(await loadRoom(knock.roomId), socket.user.id)) {
      return ack({ error: 'Only the meeting admin can let people in' });
    }
    // The admin check awaited: answer only the request that was checked, not
    // one the socket made since (possibly for another meeting).
    if (findKnock(socketId)?.requestId !== knock.requestId) return ack({ error: 'That request is no longer waiting' });
    removeKnock(socketId);
    if (allow === true) admit(knock.roomId, knock.user.id);
    io.to(socketId).emit('knock-result', { admitted: allow === true, roomId: knock.roomId, requestId });
    await notifyAdmins(io, knock.roomId);
    return ack({ ok: true });
  });
}
