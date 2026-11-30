import type { Server, Socket } from 'socket.io';
import { BREAKOUT_LIMITS, type BreakoutStateDto } from '@a-meet/contracts';
import { Room } from '../models/Room.js';
import { createUniqueRoom } from '../controllers/room.controller.js';
import { isMeetingEnded, markMeetingEnded } from '../rooms/ended-meetings.js';
import { isRoomAdmin } from '../rooms/room-admin.js';
import { logger } from '../config/logger.js';
import { getRoomSockets, getRoomUsers, getUserRoom } from './room-manager.js';
import { socketRateLimiter } from './rate-limit.js';
import {
  assignParticipants, closeBreakouts, getBreakoutForChild, getBreakouts, openBreakouts,
  releaseBreakouts, reserveBreakouts,
} from '../rooms/breakout-manager.js';

// Breakout rooms. The host opens N child meetings from the main one; each
// participant is told which child to move to. The host can message every room
// at once, visit any room, and close them all (everyone is sent back).

type IoLike = Pick<Server, 'to'>;
type Ack = (response: unknown) => void;
/** Room.title's schema maxlength. */
const TITLE_MAX = 200;

/** "<meeting> · Room N", shortening the meeting's name so it fits the title limit. */
function childTitle(label: string, n: number) {
  const suffix = ` · Room ${n}`;
  const room = TITLE_MAX - suffix.length;
  const head = label.length > room ? `${label.slice(0, room - 1).trimEnd()}…` : label;
  return `${head}${suffix}`;
}

interface RoomDoc { roomId: string; title?: string; parentRoomId?: string | null }

async function loadRoom(roomId: string): Promise<RoomDoc | null> {
  try {
    return await Room.findOne({ roomId }).select('roomId host admin title parentRoomId').lean() as RoomDoc | null;
  } catch {
    return null;
  }
}

/** The main meeting a room belongs to (itself if it isn't a breakout). */
function parentOf(roomId: string) {
  return getBreakoutForChild(roomId)?.parentRoomId ?? roomId;
}

function stateFor(parentRoomId: string): BreakoutStateDto {
  const session = getBreakouts(parentRoomId);
  if (!session) return { active: false, parentRoomId, rooms: [], openedAt: null };
  return {
    active: true,
    parentRoomId,
    openedAt: session.openedAt,
    rooms: session.rooms.map((r) => ({
      ...r,
      members: getRoomUsers(r.roomId).map((u) => ({ id: u.id, name: u.name })),
    })),
  };
}

async function notifyAdmins(io: IoLike, parentRoomId: string) {
  const parent = await loadRoom(parentRoomId);
  const state = stateFor(parentRoomId);
  const roomIds = [parentRoomId, ...state.rooms.map((r) => r.roomId)];
  for (const roomId of roomIds) {
    for (const [sid, u] of getRoomSockets(roomId)) {
      if (isRoomAdmin(parent, u.id)) io.to(sid).emit('breakout-state', state);
    }
  }
}

/** On join: admins get the overview; everyone's roster changes refresh it. */
export async function emitBreakoutSnapshot(socket: Pick<Socket, 'emit' | 'user'>, roomId: string) {
  const parentRoomId = parentOf(roomId);
  if (!getBreakouts(parentRoomId)) return;
  if (isRoomAdmin(await loadRoom(parentRoomId), socket.user.id)) socket.emit('breakout-state', stateFor(parentRoomId));
}

/** Membership changed somewhere in a breakout session: refresh admin overviews. */
export function refreshBreakoutOverview(io: IoLike, roomId: string) {
  const parentRoomId = parentOf(roomId);
  if (getBreakouts(parentRoomId)) void notifyAdmins(io, parentRoomId);
}

/**
 * End a parent's breakout rooms: mark the children ended (admission refuses
 * them at once), tell everyone in them, then deactivate them in the database.
 * The session is forgotten only once that write succeeds, so a failed end is
 * retried by ending again. Returns false when no breakouts were open; throws
 * when the write fails.
 */
export async function endBreakoutSession(
  io: IoLike, parentRoomId: string, notice: 'breakout-closed' | 'sfu-meeting-ended',
): Promise<boolean> {
  const session = getBreakouts(parentRoomId);
  if (!session) return false;
  const children = session.rooms.map((r) => r.roomId);
  children.forEach((roomId) => markMeetingEnded(roomId));
  for (const roomId of children) {
    if (notice === 'breakout-closed') io.to(roomId).emit('breakout-closed', { parentRoomId });
    else io.to(roomId).emit('sfu-meeting-ended');
  }
  await Room.updateMany({ roomId: { $in: children } }, { $set: { active: false } });
  closeBreakouts(parentRoomId);
  logger.info({ event: 'breakout.closed', roomId: parentRoomId, rooms: children.length }, 'breakout rooms closed');
  return true;
}

export function registerBreakoutHandlers(io: IoLike, socket: Socket) {
  const on = (event: string, fn: (parentRoomId: string, payload: unknown, ack: Ack) => unknown) => {
    socket.on(event, socketRateLimiter.guard(socket, 'chat', event, (...args: unknown[]) => {
      const maybeAck = args.at(-1);
      const ack: Ack = typeof maybeAck === 'function' ? maybeAck as Ack : () => {};
      const roomId = getUserRoom(socket.id);
      if (!roomId) return ack({ error: 'Join the meeting first' });
      const parentRoomId = parentOf(roomId);
      return (async () => {
        const parent = await loadRoom(parentRoomId);
        if (!isRoomAdmin(parent, socket.user.id)) return ack({ error: 'Only the meeting admin can manage breakout rooms' });
        return fn(parentRoomId, args[0], ack);
      })().catch((err) => {
        logger.warn({ event: 'breakout.handlerFailed', socketEvent: event, err: err instanceof Error ? err.message : String(err) }, 'breakout handler failed');
        ack({ error: 'Something went wrong' });
      });
    }));
  };

  on('breakout-open', async (parentRoomId, payload, ack) => {
    const { count, assignments } = (payload ?? {}) as { count?: unknown; assignments?: unknown };
    if (!Number.isInteger(count) || (count as number) < 1 || (count as number) > BREAKOUT_LIMITS.maxRooms) {
      return ack({ error: `Choose between 1 and ${BREAKOUT_LIMITS.maxRooms} rooms` });
    }
    const n = count as number;
    // Reserve before the first await: concurrent opens must not both get here.
    if (!reserveBreakouts(parentRoomId)) return ack({ error: 'Breakout rooms are already open' });
    const rooms: Array<{ roomId: string; name: string }> = [];
    let opened = false;
    try {
      const parent = await loadRoom(parentRoomId);
      if (parent?.parentRoomId) return ack({ error: 'Breakout rooms can only be opened from the main meeting' });

      const label = parent?.title?.trim() || 'Meeting';
      for (let i = 0; i < n; i += 1) {
        const doc = await createUniqueRoom({
          host: socket.user.id, admin: socket.user.id, title: childTitle(label, i + 1), parentRoomId,
        });
        if (!doc) return ack({ error: 'Could not create breakout rooms' });
        rooms.push({ roomId: doc.roomId as string, name: `Room ${i + 1}` });
        // The meeting can end during these awaits; then the rooms are rolled back.
        if (isMeetingEnded(parentRoomId)) return ack({ error: 'The meeting has ended' });
      }
      opened = true;
    } finally {
      releaseBreakouts(parentRoomId);
      // A partial open leaves no orphaned live child meetings behind.
      if (!opened && rooms.length) {
        rooms.forEach((r) => markMeetingEnded(r.roomId));
        await Room.updateMany({ roomId: { $in: rooms.map((r) => r.roomId) } }, { $set: { active: false } });
      }
    }

    // Everyone in the main meeting except the admin running it.
    const people = getRoomUsers(parentRoomId).filter((u) => u.id !== socket.user.id);
    const manual = (assignments && typeof assignments === 'object' ? assignments : {}) as Record<string, number>;
    const groups = assignParticipants(people.map((u) => u.id), n, Math.random, manual);
    const byUser: Record<string, string> = {};
    groups.forEach((ids, i) => ids.forEach((id) => { byUser[id] = rooms[i].roomId; }));
    openBreakouts(parentRoomId, rooms, byUser);

    for (const [sid, u] of getRoomSockets(parentRoomId)) {
      const target = byUser[u.id];
      if (!target) continue;
      const room = rooms.find((r) => r.roomId === target)!;
      io.to(sid).emit('breakout-assigned', { roomId: room.roomId, name: room.name, parentRoomId });
    }
    logger.info({ event: 'breakout.opened', roomId: parentRoomId, rooms: n, people: people.length }, 'breakout rooms opened');
    await notifyAdmins(io, parentRoomId);
    return ack({ ok: true, state: stateFor(parentRoomId) });
  });

  on('breakout-broadcast', (parentRoomId, payload, ack) => {
    const text = (payload as { text?: unknown } | undefined)?.text;
    if (typeof text !== 'string' || !text.trim()) return ack({ error: 'Enter a message' });
    if (text.length > BREAKOUT_LIMITS.messageMax) return ack({ error: `Keep it under ${BREAKOUT_LIMITS.messageMax} characters` });
    const session = getBreakouts(parentRoomId);
    if (!session) return ack({ error: 'No breakout rooms are open' });
    const message = { from: socket.user.name, text: text.trim() };
    for (const roomId of [parentRoomId, ...session.rooms.map((r) => r.roomId)]) io.to(roomId).emit('breakout-message', message);
    return ack({ ok: true });
  });

  on('breakout-close', async (parentRoomId, _payload, ack) => {
    let closed;
    try {
      closed = await endBreakoutSession(io, parentRoomId, 'breakout-closed');
    } catch (err) {
      logger.warn({ event: 'breakout.closeFailed', roomId: parentRoomId, err: err instanceof Error ? err.message : String(err) }, 'could not close breakout rooms');
      return ack({ error: 'Could not close breakout rooms — try again' });
    }
    if (!closed) return ack({ error: 'No breakout rooms are open' });
    await notifyAdmins(io, parentRoomId);
    return ack({ ok: true });
  });
}
