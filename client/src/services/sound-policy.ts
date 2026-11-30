// When (and how loudly) a sound should play — kept separate from what it sounds like.
//
// - Presence: a burst of arrivals is one chime, not five; meetings above
//   LARGE_MEETING people stay quiet on join/leave (the notes still show).
// - Focus: while you present or talk, chat and reaction sounds drop to a soft
//   tick so they don't pull you off your sentence. A knock is never softened.
// - Categories: the kinds of sound people most often want to silence on their own.

import type { SoundName } from './sound-engine';

export type SoundCategory = 'people' | 'chat' | 'social';
export const SOUND_CATEGORIES: readonly SoundCategory[] = ['people', 'chat', 'social'];

export const LARGE_MEETING = 10;
export const PRESENCE_WINDOW_MS = 2000;
export const FOCUS_GAIN = 0.35;

const CATEGORY: Partial<Record<SoundName, SoundCategory>> = {
  join: 'people', leave: 'people', message: 'chat', reaction: 'social', raiseHand: 'social',
};

/** The switchable category a sound belongs to, or null if only the main switch controls it. */
export function categoryOf(name: SoundName): SoundCategory | null {
  return CATEGORY[name] ?? null;
}

export interface FocusState { presenting: boolean; speaking: boolean }

/** Gain multiplier for a sound given what you're doing right now. */
export function focusGain(name: SoundName, focus: FocusState): number {
  if ((name === 'message' || name === 'reaction') && (focus.presenting || focus.speaking)) return FOCUS_GAIN;
  return 1;
}

/**
 * Returns a function to call on every peer join/leave with the new participant
 * count; it plays at most one chime per kind per PRESENCE_WINDOW_MS, and none
 * in large meetings. Returns whether it chimed.
 */
export function createPresenceChimer(
  play: (kind: 'join' | 'leave') => void,
  now: () => number = () => Date.now(),
): (kind: 'join' | 'leave', participantCount: number) => boolean {
  const last: Record<'join' | 'leave', number> = { join: -Infinity, leave: -Infinity };
  return (kind, participantCount) => {
    if (participantCount > LARGE_MEETING) return false;
    const t = now();
    if (t - last[kind] < PRESENCE_WINDOW_MS) return false;
    last[kind] = t;
    play(kind);
    return true;
  };
}
