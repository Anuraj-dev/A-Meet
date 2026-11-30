// Meetings ended in this process, remembered briefly. Admission reads the Room
// document once and then awaits other work (router creation); a host ending the
// meeting meanwhile flips `active` in the database, which that read can't see.
// The mark closes that window. It only has to outlive in-flight admissions —
// later ones read `active: false` — so it lapses after a while.

const TTL_MS = 10 * 60 * 1000;
const ended = new Map<string, number>(); // roomId → expiry

export function markMeetingEnded(roomId: string, now = Date.now()) {
  for (const [id, expires] of ended) if (expires <= now) ended.delete(id);
  ended.set(roomId, now + TTL_MS);
}

export function isMeetingEnded(roomId: string, now = Date.now()) {
  const expires = ended.get(roomId);
  return expires !== undefined && expires > now;
}

/** Tests: drop a mark. */
export function forgetEnded(roomId: string) {
  ended.delete(roomId);
}
