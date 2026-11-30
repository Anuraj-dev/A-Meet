// Deterministic per-participant color for camera-off tiles (Meet-style
// full-bleed colored background). Saturated, legible against white text.
// Shared by VideoTile and the Picture-in-Picture canvas so a person keeps the
// same color in the main grid and the mini player.
// Muted, warm-leaning tones that sit with the ember/graphite theme (the old
// saturated Google palette clashed with it) while staying distinct per person
// and legible behind white initials.
export const PEER_COLORS = [
  '#c2603f', '#5f8a73', '#5a7aa6', '#8d5f9e',
  '#b7884a', '#3f8c8c', '#b35a73', '#7a8a4f',
];

export function getPeerColor(name?: string | null): string {
  if (!name) return PEER_COLORS[0];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PEER_COLORS[h % PEER_COLORS.length];
}
