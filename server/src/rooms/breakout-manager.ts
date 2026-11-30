// Breakout rooms: child meetings opened from a parent. The child rooms are
// ordinary Room documents (own code, own SFU router); this module only tracks
// which children belong to which parent and who was sent where.

export interface BreakoutRoom { roomId: string; name: string }
export interface BreakoutSession {
  parentRoomId: string;
  rooms: BreakoutRoom[];
  /** userId → child roomId */
  assignments: Record<string, string>;
  openedAt: number;
}

const sessions = new Map<string, BreakoutSession>();
const childToParent = new Map<string, string>();
const opening = new Set<string>();

/**
 * Claim the right to open breakouts for a parent, synchronously, before any
 * await — so two concurrent opens can't both create a session. False when a
 * session is open or another open is already in flight.
 */
export function reserveBreakouts(parentRoomId: string): boolean {
  if (sessions.has(parentRoomId) || opening.has(parentRoomId)) return false;
  opening.add(parentRoomId);
  return true;
}

export function releaseBreakouts(parentRoomId: string) {
  opening.delete(parentRoomId);
}

/** Shuffle then deal people into `count` rooms; manual picks (userId → index) win. */
export function assignParticipants(
  userIds: string[], count: number, rand: () => number, manual: Record<string, number> = {},
): string[][] {
  const groups: string[][] = Array.from({ length: count }, () => []);
  const rest: string[] = [];
  for (const id of userIds) {
    const idx = manual[id];
    if (Number.isInteger(idx) && idx >= 0 && idx < count) groups[idx].push(id);
    else rest.push(id);
  }
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  for (const id of rest) {
    // Always top up the currently smallest room.
    let smallest = 0;
    for (let g = 1; g < count; g += 1) if (groups[g].length < groups[smallest].length) smallest = g;
    groups[smallest].push(id);
  }
  return groups;
}

export function openBreakouts(parentRoomId: string, rooms: BreakoutRoom[], assignments: Record<string, string>, now = Date.now()) {
  const session: BreakoutSession = { parentRoomId, rooms, assignments, openedAt: now };
  sessions.set(parentRoomId, session);
  for (const r of rooms) childToParent.set(r.roomId, parentRoomId);
  return session;
}

export function getBreakouts(parentRoomId: string): BreakoutSession | null {
  return sessions.get(parentRoomId) ?? null;
}

export function getBreakoutForChild(childRoomId: string): (BreakoutRoom & { parentRoomId: string }) | null {
  const parentRoomId = childToParent.get(childRoomId);
  const room = parentRoomId ? sessions.get(parentRoomId)?.rooms.find((r) => r.roomId === childRoomId) : undefined;
  return parentRoomId && room ? { ...room, parentRoomId } : null;
}

/** End the session; returns the child room ids so callers can notify / deactivate them. */
export function closeBreakouts(parentRoomId: string): string[] {
  const session = sessions.get(parentRoomId);
  if (!session) return [];
  sessions.delete(parentRoomId);
  for (const r of session.rooms) childToParent.delete(r.roomId);
  return session.rooms.map((r) => r.roomId);
}

export function clearBreakouts(parentRoomId: string) {
  opening.delete(parentRoomId);
  closeBreakouts(parentRoomId);
}
