// rooms/meeting-admission — the one admission check shared by join-room and the
// SFU entry point. Real lock / breakout / presence state; only the Room model
// is mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/models/Room.js', () => ({ Room: { findOne: vi.fn() } }));

import { parseRoomCode, prepareAdmission } from '../src/rooms/meeting-admission.js';
import { admit, clearAccess, setLocked } from '../src/rooms/room-access.js';
import { clearBreakouts, openBreakouts } from '../src/rooms/breakout-manager.js';
import { forgetEnded, isMeetingEnded, markMeetingEnded } from '../src/rooms/ended-meetings.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { Room } from '../src/models/Room.js';

const MAIN = 'mai-nmee-tng';
const CHILD = 'chi-ldro-oma';
const OTHER_CHILD = 'chi-ldro-omb';
const HOST = 'u-host';

let docs;
beforeEach(() => {
  docs = {
    [MAIN]: { admin: HOST, active: true, parentRoomId: null },
    [CHILD]: { admin: HOST, active: true, parentRoomId: MAIN },
    [OTHER_CHILD]: { admin: HOST, active: true, parentRoomId: MAIN },
  };
  vi.mocked(Room.findOne).mockImplementation(({ roomId }) => ({
    select: () => ({ lean: async () => docs[roomId] ?? null }),
  }));
});
afterEach(() => {
  clearAccess(MAIN); clearAccess(CHILD);
  clearBreakouts(MAIN);
  removeUser('s-x');
  forgetEnded(MAIN); forgetEnded(CHILD);
});

const decide = async (roomId, userId) => (await prepareAdmission(roomId, userId)).check();

describe('parseRoomCode', () => {
  it.each([
    ['abc-defg-hij', 'abc-defg-hij'],
    ['  ABC-DEFG-HIJ ', 'abc-defg-hij'],
    ['not-a-code', null],
    ['Xy1AbCdEfGhIjKlMnOp', null], // the shape of a Socket.IO socket id
    ['', null],
    [42, null],
    [undefined, null],
  ])('%j → %j', (input, expected) => {
    expect(parseRoomCode(input)).toBe(expected);
  });
});

describe('main meetings', () => {
  it('refuses a meeting that does not exist', async () => {
    expect(await decide('zzz-zzzz-zzz', 'u-1')).toEqual({ ok: false, reason: 'not-found' });
  });

  it('refuses a meeting that has ended, even for its admin', async () => {
    docs[MAIN].active = false;
    expect(await decide(MAIN, 'u-1')).toEqual({ ok: false, reason: 'ended' });
    expect(await decide(MAIN, HOST)).toEqual({ ok: false, reason: 'ended' });
  });

  it('admits anyone to an unlocked active meeting', async () => {
    expect(await decide(MAIN, 'u-1')).toEqual({ ok: true });
  });

  it('a locked meeting admits only the admin and admitted users', async () => {
    setLocked(MAIN, true, []);
    expect(await decide(MAIN, 'u-1')).toEqual({ ok: false, reason: 'locked' });
    expect(await decide(MAIN, HOST)).toEqual({ ok: true });
    admit(MAIN, 'u-1');
    expect(await decide(MAIN, 'u-1')).toEqual({ ok: true });
  });

  it('a locked meeting still admits a user already present in it (a second tab)', async () => {
    addUser(MAIN, 's-x', { id: 'u-present', name: 'P' });
    setLocked(MAIN, true, []);
    expect(await decide(MAIN, 'u-present')).toEqual({ ok: true });
  });

  it('check() re-reads the lock state, so a lock during other work is seen', async () => {
    const admission = await prepareAdmission(MAIN, 'u-1');
    expect(admission.check()).toEqual({ ok: true });
    setLocked(MAIN, true, []);
    expect(admission.check()).toEqual({ ok: false, reason: 'locked' });
  });
});

describe('a meeting ended while admission was in progress', () => {
  it('check() sees an end marked after the documents were loaded', async () => {
    const admission = await prepareAdmission(MAIN, HOST);
    markMeetingEnded(MAIN);
    expect(admission.check()).toEqual({ ok: false, reason: 'ended' });
  });

  it('a breakout whose parent was just ended is refused', async () => {
    openBreakouts(MAIN, [{ roomId: CHILD, name: 'Room 1' }], { 'u-1': CHILD });
    const admission = await prepareAdmission(CHILD, 'u-1');
    markMeetingEnded(MAIN);
    expect(admission.check()).toEqual({ ok: false, reason: 'ended' });
  });

  it('the mark lapses once the database has long since caught up', () => {
    markMeetingEnded(MAIN, 0);
    expect(isMeetingEnded(MAIN, 1)).toBe(true);
    expect(isMeetingEnded(MAIN, 24 * 60 * 60 * 1000)).toBe(false);
  });
});

describe('breakout rooms are entered through the parent', () => {
  beforeEach(() => {
    openBreakouts(MAIN, [{ roomId: CHILD, name: 'Room 1' }, { roomId: OTHER_CHILD, name: 'Room 2' }], { 'u-1': CHILD });
  });

  it('a user admitted to the parent may join', async () => {
    expect(await decide(CHILD, 'u-1')).toEqual({ ok: true });
  });

  it('a user never admitted to a locked parent is refused', async () => {
    setLocked(MAIN, true, ['u-1']);
    expect(await decide(CHILD, 'u-stranger')).toEqual({ ok: false, reason: 'locked' });
    expect(await decide(CHILD, 'u-1')).toEqual({ ok: true });
  });

  it('a non-admin may enter only the breakout they are assigned to', async () => {
    expect(await decide(OTHER_CHILD, 'u-1')).toEqual({ ok: false, reason: 'locked' });
    expect(await decide(CHILD, 'u-unassigned')).toEqual({ ok: false, reason: 'locked' });
  });

  it('the parent admin may always join', async () => {
    setLocked(MAIN, true, []);
    expect(await decide(CHILD, HOST)).toEqual({ ok: true });
  });

  it('a child whose breakout session is closed is refused', async () => {
    clearBreakouts(MAIN);
    expect(await decide(CHILD, 'u-1')).toEqual({ ok: false, reason: 'ended' });
    expect(await decide(CHILD, HOST)).toEqual({ ok: false, reason: 'ended' });
  });

  it('a child of an ended parent is refused', async () => {
    docs[MAIN].active = false;
    expect(await decide(CHILD, 'u-1')).toEqual({ ok: false, reason: 'ended' });
  });

  it('a child claiming a parent whose session does not list it is refused', async () => {
    docs['rog-uech-ild'] = { admin: 'u-1', active: true, parentRoomId: MAIN };
    expect(await decide('rog-uech-ild', 'u-1')).toEqual({ ok: false, reason: 'ended' });
  });
});
