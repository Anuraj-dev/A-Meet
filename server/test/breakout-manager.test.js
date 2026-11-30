import { afterEach, describe, expect, it } from 'vitest';
import {
  assignParticipants, clearBreakouts, closeBreakouts, getBreakoutForChild, getBreakouts, openBreakouts,
} from '../src/rooms/breakout-manager.js';

afterEach(() => { clearBreakouts('parent-a'); });

describe('assignParticipants', () => {
  it('spreads people round-robin as evenly as possible', () => {
    const groups = assignParticipants(['a', 'b', 'c', 'd', 'e'], 2, () => 0.5);
    expect(groups.map((g) => g.length).sort()).toEqual([2, 3]);
    expect(groups.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('never makes more rooms than requested, and allows empty rooms when there are few people', () => {
    expect(assignParticipants(['a'], 3, Math.random)).toHaveLength(3);
  });

  it('honours manual assignments and auto-places the rest', () => {
    const groups = assignParticipants(['a', 'b', 'c'], 2, () => 0, { a: 1, b: 1 });
    expect(groups[1]).toEqual(expect.arrayContaining(['a', 'b']));
    expect(groups.flat().sort()).toEqual(['a', 'b', 'c']);
  });

  it('ignores out-of-range manual indexes', () => {
    const groups = assignParticipants(['a'], 2, () => 0, { a: 9 });
    expect(groups.flat()).toEqual(['a']);
  });
});

describe('breakout session state', () => {
  const rooms = [{ roomId: 'aaa-aaaa-aaa', name: 'Room 1' }, { roomId: 'bbb-bbbb-bbb', name: 'Room 2' }];

  it('tracks rooms and assignments for a parent and resolves children back to it', () => {
    openBreakouts('parent-a', rooms, { u1: 'aaa-aaaa-aaa', u2: 'bbb-bbbb-bbb' }, 1000);
    expect(getBreakouts('parent-a')).toMatchObject({ parentRoomId: 'parent-a', rooms, openedAt: 1000 });
    expect(getBreakoutForChild('bbb-bbbb-bbb')).toMatchObject({ parentRoomId: 'parent-a', name: 'Room 2' });
  });

  it('closing returns the child room ids and forgets everything', () => {
    openBreakouts('parent-a', rooms, {}, 0);
    expect(closeBreakouts('parent-a')).toEqual(['aaa-aaaa-aaa', 'bbb-bbbb-bbb']);
    expect(getBreakouts('parent-a')).toBeNull();
    expect(getBreakoutForChild('aaa-aaaa-aaa')).toBeNull();
  });
});
