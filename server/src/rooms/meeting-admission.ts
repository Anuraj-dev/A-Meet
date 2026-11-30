import { Room } from '../models/Room.js';
import { isRoomAdmin } from './room-admin.js';
import { canEnter } from './room-access.js';
import { getBreakoutForChild, getBreakouts } from './breakout-manager.js';
import { isUserInRoom } from '../socket/room-manager.js';
import { isMeetingEnded } from './ended-meetings.js';

// One admission check for every way into a meeting: signaling (join-room) and
// media (the SFU entry point). Both subscribe the socket to a Socket.IO room
// named after the meeting code, so the code is validated against the real
// format first — Socket.IO also uses socket ids as private room names, and a
// free-form string would let a client subscribe to another socket's channel.

/** Google Meet-style code, the same format the REST layer and room creation use. */
export const ROOM_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/** A normalized meeting code, or null when the value isn't one. */
export function parseRoomCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toLowerCase();
  return ROOM_CODE.test(code) ? code : null;
}

export type AdmissionDenial = 'not-found' | 'ended' | 'locked';
export type AdmissionResult = { ok: true } | { ok: false; reason: AdmissionDenial };

export interface Admission {
  roomId: string;
  /**
   * Decide against the CURRENT lock / breakout state using the room documents
   * loaded once. Cheap and synchronous, so a caller that awaits other work
   * (router creation) re-runs it right before registering the user.
   */
  check(): AdmissionResult;
}

interface RoomDoc { host?: unknown; admin?: unknown; active?: boolean; parentRoomId?: string | null }

async function loadRoom(roomId: string): Promise<RoomDoc | null> {
  return await Room.findOne({ roomId }).select('host admin active parentRoomId').lean() as RoomDoc | null;
}

/** Load what admission needs. Throws on a database error; callers decide how to fail. */
export async function prepareAdmission(roomId: string, userId: string): Promise<Admission> {
  const room = await loadRoom(roomId);
  const parentRoomId = room?.parentRoomId ?? null;
  const parent = parentRoomId ? await loadRoom(parentRoomId) : null;
  const isAdmin = isRoomAdmin(room, userId);
  const isParentAdmin = parent ? isRoomAdmin(parent, userId) : false;

  const check = (): AdmissionResult => {
    if (!room) return { ok: false, reason: 'not-found' };
    // The documents were read once; an end since then is only in memory.
    if (room.active === false || isMeetingEnded(roomId)) return { ok: false, reason: 'ended' };
    if (parentRoomId) {
      // A breakout is entered through its parent: the session must still be
      // open, and the caller must be the parent's admin, or admitted to the
      // parent and assigned to this very room.
      if (getBreakoutForChild(roomId)?.parentRoomId !== parentRoomId) return { ok: false, reason: 'ended' };
      if (!parent || parent.active === false || isMeetingEnded(parentRoomId)) return { ok: false, reason: 'ended' };
      if (isParentAdmin || isAdmin) return { ok: true };
      if (!canEnter(parentRoomId, userId, false)) return { ok: false, reason: 'locked' };
      if (getBreakouts(parentRoomId)?.assignments[userId] !== roomId) return { ok: false, reason: 'locked' };
    }
    if (canEnter(roomId, userId, isAdmin) || isUserInRoom(roomId, userId)) return { ok: true };
    return { ok: false, reason: 'locked' };
  };

  return { roomId, check };
}
