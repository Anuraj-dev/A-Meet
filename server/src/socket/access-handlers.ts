import type { Server, Socket } from 'socket.io';
import { Room } from '../models/Room.js';
import { isRoomAdmin } from '../rooms/room-admin.js';
import { logger } from '../config/logger.js';
import { getRoomSockets, getRoomUsers, getUserRoom } from './room-manager.js';
import { socketRateLimiter } from './rate-limit.js';
import {
  addKnock, admit, canEnter, findKnock, isLocked, listKnocks, removeKnock, setLocked,
} from '../rooms/room-access.js';
import type { AuthUser } from '../types.js';
import { attendanceReport } from '../rooms/attendance.js';
import { getPolicy, updatePolicy } from '../rooms/room-policy.js';

// Meeting lock + knock-to-join ("ask to join"), Meet-style. Enforced at
// join-room and at the SFU entry point (mayJoinRoom), so skipping the lobby
// UI gains nothing.

type IoLike = Pick<Server, 'to'>;
type Ack = (response: unknown) => void;
const ROOM_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

async function loadRoom(roomId: string) {
  try {
    return await Room.findOne({ roomId }).select('host admin active').lean();
  } catch (err) {
    logger.warn({ event: 'access.roomLookupFailed', roomId, err: err instanceof Error ? err.message : String(err) }, 'room lookup failed');
    return null;
  }
}

/** Gate for join-room and the SFU entry point. */
export async function mayJoinRoom(roomId: string, user: Pick<AuthUser, 'id'>): Promise<boolean> {
  if (canEnter(roomId, user.id, false)) return true;
  return isRoomAdmin(await loadRoom(roomId), user.id);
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
    setLocked(roomId, locked, getRoomUsers(roomId).map((u) => u.id));
    io.to(roomId).emit('room-lock-state', { locked });
    logger.info({ event: locked ? 'room.locked' : 'room.unlocked', roomId, userId: socket.user.id }, 'meeting lock changed');
    // Unlocking lets everyone waiting straight in.
    if (!locked) {
      for (const k of listKnocks(roomId)) {
        removeKnock(k.socketId);
        io.to(k.socketId).emit('knock-result', { admitted: true });
      }
      await notifyAdmins(io, roomId);
    }
    return ack({ ok: true });
  });

  on('knock', async (payload, ack) => {
    const roomId = (payload as { roomId?: unknown } | undefined)?.roomId;
    if (typeof roomId !== 'string' || !ROOM_CODE.test(roomId)) return ack({ error: 'Invalid meeting code' });
    const room = await loadRoom(roomId);
    if (!room) return ack({ error: 'Meeting not found' });
    if (canEnter(roomId, socket.user.id, isRoomAdmin(room, socket.user.id))) return ack({ ok: true, status: 'admitted' });
    addKnock(roomId, socket.id, socket.user);
    await notifyAdmins(io, roomId);
    logger.info({ event: 'room.knock', roomId, userId: socket.user.id }, 'asked to join a locked meeting');
    return ack({ ok: true, status: 'waiting' });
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

  socket.on('knock-cancel', () => handleAccessDisconnect(io, socket.id));

  on('knock-respond', async (payload, ack) => {
    const { socketId, admit: allow } = (payload ?? {}) as { socketId?: unknown; admit?: unknown };
    if (typeof socketId !== 'string') return ack({ error: 'Invalid request' });
    const knock = findKnock(socketId);
    if (!knock) return ack({ error: 'That request is no longer waiting' });
    if (getUserRoom(socket.id) !== knock.roomId || !isRoomAdmin(await loadRoom(knock.roomId), socket.user.id)) {
      return ack({ error: 'Only the meeting admin can let people in' });
    }
    removeKnock(socketId);
    if (allow === true) admit(knock.roomId, knock.user.id);
    io.to(socketId).emit('knock-result', { admitted: allow === true });
    await notifyAdmins(io, knock.roomId);
    return ack({ ok: true });
  });
}
