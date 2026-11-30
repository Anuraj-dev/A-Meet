/**
 * Why this participant may not start presenting, or undefined if they may.
 * Enforced before the screen picker opens, by every entry point (control bar,
 * command palette), so a blocked guest never captures their screen at all.
 */
export function shareBlockedReason({ isHost, allowScreenShare }: { isHost: boolean; allowScreenShare: boolean }): string | undefined {
  return !isHost && !allowScreenShare ? 'Presenting is turned off by the host' : undefined;
}
