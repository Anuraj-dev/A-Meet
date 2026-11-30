import type { AuthUser } from '../types.js';

// Who attended, when, and for how long — per room, in memory (same lifetime
// as the other in-call state). A "visit" spans join → real leave; reconnects
// inside the leave grace window never reach recordLeave, so they don't split it.

interface Person { id: string; name: string; email: string; visits: Array<{ joinedAt: number; leftAt: number | null }> }
export interface AttendanceRow {
  id: string; name: string; email: string;
  firstJoinedAt: number; lastLeftAt: number | null; totalMs: number; visits: number; present: boolean;
}

const rooms = new Map<string, Map<string, Person>>();

export function recordJoin(roomId: string, user: AuthUser, now = Date.now()) {
  const room = rooms.get(roomId) ?? new Map<string, Person>();
  rooms.set(roomId, room);
  const person = room.get(user.id) ?? { id: user.id, name: user.name, email: user.email ?? '', visits: [] };
  person.name = user.name;
  room.set(user.id, person);
  const last = person.visits.at(-1);
  if (last && last.leftAt === null) return; // already here (another tab)
  person.visits.push({ joinedAt: now, leftAt: null });
}

export function recordLeave(roomId: string, userId: string, now = Date.now()) {
  const last = rooms.get(roomId)?.get(userId)?.visits.at(-1);
  if (last && last.leftAt === null) last.leftAt = now;
}

export function attendanceReport(roomId: string, now = Date.now()): AttendanceRow[] {
  return [...(rooms.get(roomId)?.values() ?? [])]
    .filter((p) => p.visits.length)
    .map((p) => {
      const last = p.visits.at(-1)!;
      return {
        id: p.id,
        name: p.name,
        email: p.email,
        firstJoinedAt: p.visits[0].joinedAt,
        lastLeftAt: last.leftAt,
        totalMs: p.visits.reduce((sum, v) => sum + ((v.leftAt ?? now) - v.joinedAt), 0),
        visits: p.visits.length,
        present: last.leftAt === null,
      };
    })
    .sort((a, b) => a.firstJoinedAt - b.firstJoinedAt);
}

export function clearAttendance(roomId: string) {
  rooms.delete(roomId);
}
