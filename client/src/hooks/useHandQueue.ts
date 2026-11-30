import { useState } from 'react';

/**
 * Raised-hand queue: id → 1-based position, in the order hands went up.
 * Uses the derived-state-during-render pattern (no effect) so positions are
 * correct on the same render the hand state changes.
 */
export function useHandQueue(people: Array<{ id: string; handRaised?: boolean }>): Record<string, number> {
  const [raisedAt, setRaisedAt] = useState<Record<string, number>>({});
  const raised = new Set(people.filter((p) => p.handRaised).map((p) => p.id));
  const known = Object.keys(raisedAt);
  const changed = known.some((id) => !raised.has(id)) || [...raised].some((id) => !(id in raisedAt));
  let current = raisedAt;
  if (changed) {
    // Arrival sequence (not wall-clock time) keeps render pure.
    let next = Math.max(0, ...Object.values(raisedAt)) + 1;
    current = {};
    for (const id of raised) current[id] = raisedAt[id] ?? next++;
    setRaisedAt(current);
  }
  const order: Record<string, number> = {};
  Object.entries(current)
    .sort(([a, ta], [b, tb]) => ta - tb || a.localeCompare(b))
    .forEach(([id], i) => { order[id] = i + 1; });
  return order;
}
