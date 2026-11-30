import { describe, expect, it, vi } from 'vitest';
import { FOCUS_GAIN, LARGE_MEETING, PRESENCE_WINDOW_MS, categoryOf, createPresenceChimer, focusGain } from './sound-policy';

describe('presence chimer', () => {
  function setup() {
    let t = 1_000;
    const play = vi.fn();
    const chime = createPresenceChimer(play, () => t);
    return { play, chime, advance: (ms: number) => { t += ms; } };
  }

  it('chimes for a join in a small meeting', () => {
    const { play, chime } = setup();
    expect(chime('join', 3)).toBe(true);
    expect(play).toHaveBeenCalledWith('join');
  });

  it('merges a burst of arrivals into one chime', () => {
    const { play, chime, advance } = setup();
    chime('join', 3);
    advance(400); chime('join', 4);
    advance(400); chime('join', 5);
    expect(play).toHaveBeenCalledTimes(1);
    advance(PRESENCE_WINDOW_MS);
    chime('join', 6);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('tracks joins and leaves separately', () => {
    const { play, chime } = setup();
    chime('join', 3);
    chime('leave', 2);
    expect(play.mock.calls).toEqual([['join'], ['leave']]);
  });

  it(`stays quiet in meetings larger than ${LARGE_MEETING} people`, () => {
    const { play, chime } = setup();
    expect(chime('join', LARGE_MEETING + 1)).toBe(false);
    expect(chime('leave', LARGE_MEETING + 5)).toBe(false);
    expect(play).not.toHaveBeenCalled();
    expect(chime('join', LARGE_MEETING)).toBe(true);
  });
});

describe('focus gain', () => {
  it('softens chat and reactions while you present or speak', () => {
    expect(focusGain('message', { presenting: true, speaking: false })).toBe(FOCUS_GAIN);
    expect(focusGain('reaction', { presenting: false, speaking: true })).toBe(FOCUS_GAIN);
    expect(FOCUS_GAIN).toBeLessThan(0.6);
  });

  it('leaves everything at full level otherwise', () => {
    expect(focusGain('message', { presenting: false, speaking: false })).toBe(1);
  });

  it('never softens a knock, your own controls or hanging up', () => {
    const busy = { presenting: true, speaking: true };
    for (const n of ['knock', 'toggleOn', 'toggleOff', 'shareStart', 'shareStop', 'callEnd'] as const) {
      expect(focusGain(n, busy), n).toBe(1);
    }
  });
});

describe('categories', () => {
  it('groups sounds people commonly want to silence', () => {
    expect(categoryOf('join')).toBe('people');
    expect(categoryOf('leave')).toBe('people');
    expect(categoryOf('message')).toBe('chat');
    expect(categoryOf('reaction')).toBe('social');
    expect(categoryOf('raiseHand')).toBe('social');
    // Always tied to the main switch only.
    expect(categoryOf('knock')).toBeNull();
    expect(categoryOf('toggleOn')).toBeNull();
  });
});
