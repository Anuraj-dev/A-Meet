import { afterEach, describe, expect, it } from 'vitest';
import {
  addKnock, admit, canEnter, clearAccess, findKnock, isLocked, listKnocks, removeKnock, setLocked,
} from '../src/rooms/room-access.js';

const ROOM = 'acc-room';
const guest = { id: 'u-guest', name: 'Gus', avatar: '' };
afterEach(() => clearAccess(ROOM));

describe('room access', () => {
  it('rooms are open by default', () => {
    expect(isLocked(ROOM)).toBe(false);
    expect(canEnter(ROOM, 'anyone', false)).toBe(true);
  });

  it('locking keeps everyone already present, and blocks newcomers', () => {
    setLocked(ROOM, true, ['u-present']);
    expect(canEnter(ROOM, 'u-present', false)).toBe(true);
    expect(canEnter(ROOM, 'u-new', false)).toBe(false);
    expect(canEnter(ROOM, 'u-new', true)).toBe(true); // admins always enter
  });

  it('admitting lets a specific user in while locked', () => {
    setLocked(ROOM, true, []);
    admit(ROOM, 'u-guest');
    expect(canEnter(ROOM, 'u-guest', false)).toBe(true);
  });

  it('unlocking opens the room again', () => {
    setLocked(ROOM, true, []);
    setLocked(ROOM, false, []);
    expect(canEnter(ROOM, 'u-new', false)).toBe(true);
  });

  it('tracks pending knocks per socket', () => {
    addKnock(ROOM, 's-1', guest, 100);
    addKnock(ROOM, 's-2', { ...guest, id: 'u-2', name: 'Two' }, 200);
    expect(listKnocks(ROOM)).toEqual([
      { socketId: 's-1', user: { id: 'u-guest', name: 'Gus', avatar: '' }, since: 100, requestId: expect.any(String) },
      { socketId: 's-2', user: { id: 'u-2', name: 'Two', avatar: '' }, since: 200, requestId: expect.any(String) },
    ]);
    expect(findKnock('s-2')).toMatchObject({ roomId: ROOM, user: { id: 'u-2' } });
    expect(removeKnock('s-1')).toBe(ROOM);
    expect(listKnocks(ROOM).map((k) => k.socketId)).toEqual(['s-2']);
    expect(removeKnock('nope')).toBeNull();
  });

  it('a socket waits on one meeting at a time; each request gets a fresh id', () => {
    const OTHER = 'bcd-efgh-ijk';
    expect(addKnock(ROOM, 's-1', guest)).toBeNull();
    const first = findKnock('s-1').requestId;
    expect(addKnock(OTHER, 's-1', guest)).toBe(ROOM);
    expect(listKnocks(ROOM)).toEqual([]);
    expect(findKnock('s-1')).toMatchObject({ roomId: OTHER });
    expect(findKnock('s-1').requestId).not.toBe(first);
    clearAccess(OTHER);
  });
});
