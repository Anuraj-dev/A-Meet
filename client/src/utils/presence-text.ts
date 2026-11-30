/** Lobby line describing who is already in the call (Meet-style). */
export function describePresence(present: Array<{ name: string }>, count: number): string {
  const names = present.map((p) => p.name || 'Someone');
  if (!count || !names.length) return 'No one else is here yet';
  if (count === 1) return `${names[0]} is in this call`;
  if (count === 2) return `${names[0]} and ${names[1]} are in this call`;
  if (count === 3 && names.length >= 3) return `${names[0]}, ${names[1]} and ${names[2]} are in this call`;
  return `${names[0]}, ${names[1]} and ${count - 2} others are in this call`;
}
