import type { AuthUser } from '../types.js';

// Meeting lock + knock-to-join. In-memory: a server restart re-opens rooms,
// which fails safe toward availability (the admin can lock again).

export interface Knock { socketId: string; user: { id: string; name: string; avatar?: string }; since: number }

const locked = new Set<string>();
const admitted = new Map<string, Set<string>>();
const knocks = new Map<string, Map<string, Knock>>();
const knockRoom = new Map<string, string>(); // socketId → roomId

export function isLocked(roomId: string) {
  return locked.has(roomId);
}

/** Lock/unlock. Locking admits everyone currently present so nobody is kicked. */
export function setLocked(roomId: string, value: boolean, presentUserIds: string[]) {
  if (value) {
    locked.add(roomId);
    const set = admitted.get(roomId) ?? new Set();
    presentUserIds.forEach((id) => set.add(id));
    admitted.set(roomId, set);
  } else {
    locked.delete(roomId);
  }
}

export function admit(roomId: string, userId: string) {
  const set = admitted.get(roomId) ?? new Set();
  set.add(userId);
  admitted.set(roomId, set);
}

export function canEnter(roomId: string, userId: string, isAdmin: boolean) {
  return !locked.has(roomId) || isAdmin || Boolean(admitted.get(roomId)?.has(userId));
}

export function addKnock(roomId: string, socketId: string, user: AuthUser, now = Date.now()) {
  const room = knocks.get(roomId) ?? new Map<string, Knock>();
  room.set(socketId, { socketId, user: { id: user.id, name: user.name, avatar: user.avatar }, since: now });
  knocks.set(roomId, room);
  knockRoom.set(socketId, roomId);
}

export function findKnock(socketId: string): (Knock & { roomId: string }) | null {
  const roomId = knockRoom.get(socketId);
  const k = roomId ? knocks.get(roomId)?.get(socketId) : undefined;
  return roomId && k ? { ...k, roomId } : null;
}

/** Remove a pending knock; returns its room (to refresh admins) or null. */
export function removeKnock(socketId: string): string | null {
  const roomId = knockRoom.get(socketId);
  if (!roomId) return null;
  knockRoom.delete(socketId);
  const room = knocks.get(roomId);
  room?.delete(socketId);
  if (room && !room.size) knocks.delete(roomId);
  return roomId;
}

export function listKnocks(roomId: string): Knock[] {
  return [...(knocks.get(roomId)?.values() ?? [])].sort((a, b) => a.since - b.since);
}

export function clearAccess(roomId: string) {
  locked.delete(roomId);
  admitted.delete(roomId);
  for (const sid of knocks.get(roomId)?.keys() ?? []) knockRoom.delete(sid);
  knocks.delete(roomId);
}
