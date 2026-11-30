import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/models/Room.js', () => ({ Room: { findOne: vi.fn() } }));
vi.mock('../src/config/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }));

import { registerAccessHandlers, emitAccessSnapshot, handleAccessDisconnect } from '../src/socket/access-handlers.js';
import { prepareAdmission } from '../src/rooms/meeting-admission.js';
import { addKnock, canEnter, findKnock, listKnocks } from '../src/rooms/room-access.js';
import { clearBreakouts, openBreakouts } from '../src/rooms/breakout-manager.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { clearAccess, isLocked } from '../src/rooms/room-access.js';
import { Room } from '../src/models/Room.js';
import { socketRateLimiter } from '../src/socket/rate-limit.js';
import { env } from '../src/config/env.js';

const mayJoinRoom = async (roomId, user) => (await prepareAdmission(roomId, user.id)).check().ok;

const ROOM = 'abc-defg-hij';
const ROOM2 = 'bcd-efgh-ijk';
const host = { id: 'u-host', name: 'Hana' };
const guest = { id: 'u-guest', name: 'Gus' };

function makeIo() {
  const emits = [];
  return { emits, to: (target) => ({ emit: (event, payload) => emits.push({ target, event, payload }) }) };
}
function makeSocket(user, id) {
  const handlers = {};
  return { id, user, handlers, on: (e, cb) => { handlers[e] = cb; }, emit: vi.fn() };
}
const call = (sock, event, payload) => new Promise((resolve) => sock.handlers[event](payload, resolve));
const requestOf = (socketId) => findKnock(socketId)?.requestId;
const sent = (io, target, event) => io.emits.filter((e) => e.target === target && e.event === event).map((e) => e.payload);

let io; let hostSock; let guestSock;
beforeEach(() => {
  vi.mocked(Room.findOne).mockReturnValue({ select: () => ({ lean: async () => ({ admin: 'u-host', active: true }) }) });
  io = makeIo();
  hostSock = makeSocket(host, 's-host');
  guestSock = makeSocket(guest, 's-guest');
  registerAccessHandlers(io, hostSock);
  registerAccessHandlers(io, guestSock);
  // The limiter is keyed per user and outlives each test: start every test
  // with a full bucket so the suite never trips it by accumulation.
  for (const sock of [hostSock, guestSock]) {
    Object.assign(socketRateLimiter.getState(sock, 'chat'), { tokens: env.rateLimit.socket.chat.capacity, violations: 0 });
  }
  addUser(ROOM, 's-host', host);
});
afterEach(() => {
  ['s-host', 's-host2', 's-guest', 's-in-child'].forEach(removeUser);
  handleAccessDisconnect(io, 's-guest');
  clearAccess(ROOM); clearAccess(ROOM2);
  clearBreakouts(ROOM);
});

describe('meeting lock', () => {
  it('only the admin can lock; the room is told', async () => {
    expect((await call(guestSock, 'room-lock', { locked: true })).error).toMatch(/join/i);
    addUser(ROOM, 's-guest', guest);
    expect((await call(guestSock, 'room-lock', { locked: true })).error).toMatch(/admin/i);
    expect((await call(hostSock, 'room-lock', { locked: true })).ok).toBe(true);
    expect(isLocked(ROOM)).toBe(true);
    expect(sent(io, ROOM, 'room-lock-state')).toEqual([{ locked: true }]);
  });
});

describe('knocking', () => {
  it('an unlocked room admits immediately', async () => {
    expect(await call(guestSock, 'knock', { roomId: ROOM })).toEqual({ ok: true, status: 'admitted' });
  });

  it('a locked room puts the guest in the waiting list and alerts admins', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    expect(await call(guestSock, 'knock', { roomId: ROOM })).toEqual({ ok: true, status: 'waiting', requestId: requestOf('s-guest') });
    expect(requestOf('s-guest')).toEqual(expect.any(String));
    await vi.waitFor(() => expect(sent(io, 's-host', 'knock-pending').at(-1)).toEqual([
      expect.objectContaining({ socketId: 's-guest', requestId: requestOf('s-guest'), user: expect.objectContaining({ name: 'Gus' }) }),
    ]));
  });

  it('the admin admits: guest is told and may now join', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);

    const requestId = requestOf('s-guest');
    expect((await call(hostSock, 'knock-respond', { socketId: 's-guest', requestId, admit: true })).ok).toBe(true);
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: true, roomId: ROOM, requestId }]);
    expect(await mayJoinRoom(ROOM, guest)).toBe(true);
    expect(sent(io, 's-host', 'knock-pending').at(-1)).toEqual([]);
  });

  it('the admin denies', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    const requestId = requestOf('s-guest');
    await call(hostSock, 'knock-respond', { socketId: 's-guest', requestId, admit: false });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: false, roomId: ROOM, requestId }]);
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);
  });

  it('non-admins cannot answer knocks', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    const intruder = makeSocket({ id: 'u-x', name: 'X' }, 's-x');
    registerAccessHandlers(io, intruder);
    await call(guestSock, 'knock', { roomId: ROOM });
    expect((await call(intruder, 'knock-respond', { socketId: 's-guest', requestId: requestOf('s-guest'), admit: true })).error).toBeTruthy();
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);
  });

  it('a knocker who leaves the lobby disappears from the list', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    guestSock.handlers['knock-cancel']();
    await vi.waitFor(() => expect(sent(io, 's-host', 'knock-pending').at(-1)).toEqual([]));
  });

  it('rejects unknown rooms', async () => {
    vi.mocked(Room.findOne).mockReturnValue({ select: () => ({ lean: async () => null }) });
    expect((await call(guestSock, 'knock', { roomId: 'zzz-zzzz-zzz' })).error).toMatch(/not found/i);
  });

  it('the admin always may join a locked room', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    expect(await mayJoinRoom(ROOM, { id: 'u-host', name: 'Hana' })).toBe(true);
  });
});

describe('one knock per socket', () => {
  beforeEach(async () => {
    addUser(ROOM2, 's-host2', host);
    await call(hostSock, 'room-lock', { locked: true });
    const host2 = makeSocket(host, 's-host2');
    registerAccessHandlers(io, host2);
    await call(host2, 'room-lock', { locked: true });
  });

  it('knocking on a second meeting withdraws the first request', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    expect(listKnocks(ROOM)).toHaveLength(1);
    await call(guestSock, 'knock', { roomId: ROOM2 });
    expect(listKnocks(ROOM)).toEqual([]);
    expect(listKnocks(ROOM2)).toEqual([expect.objectContaining({ socketId: 's-guest' })]);
    // The first meeting's admins see the request disappear.
    await vi.waitFor(() => expect(sent(io, 's-host', 'knock-pending').at(-1)).toEqual([]));
  });

  it('acknowledges a waiting request before telling the admins, so an unlock in between reaches the guest', async () => {
    let release;
    vi.mocked(Room.findOne)
      .mockReturnValueOnce({ select: () => ({ lean: async () => ({ admin: 'u-host', active: true }) }) })
      .mockReturnValueOnce({ select: () => ({ lean: () => new Promise((resolve) => {
        release = () => resolve({ admin: 'u-host', active: true });
      }) }) });
    let ack;
    guestSock.handlers.knock({ roomId: ROOM }, (a) => { ack = a; });
    // The admin notification lookup is now held open.
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(ack).toEqual({ ok: true, status: 'waiting', requestId: requestOf('s-guest') });
    release();
  });

  it('a socket that disconnects during the room lookup leaves no knock behind', async () => {
    vi.mocked(Room.findOne).mockReturnValueOnce({ select: () => ({ lean: async () => {
      guestSock.disconnected = true;
      handleAccessDisconnect(io, 's-guest');
      return { admin: 'u-host', active: true };
    } }) });
    const ack = await call(guestSock, 'knock', { roomId: ROOM });
    expect(ack.error).toBeTruthy();
    expect(listKnocks(ROOM)).toEqual([]);
    expect(findKnock('s-guest')).toBeNull();
  });

  it('an answer to a request the socket replaced does not touch the new one', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    // While the host's answer is being checked, the guest knocks elsewhere.
    vi.mocked(Room.findOne).mockReturnValueOnce({ select: () => ({ lean: async () => {
      addKnock(ROOM2, 's-guest', guest);
      return { admin: 'u-host', active: true };
    } }) });
    const ack = await call(hostSock, 'knock-respond', { socketId: 's-guest', requestId: requestOf('s-guest'), admit: true });
    expect(ack.error).toMatch(/no longer waiting/i);
    expect(findKnock('s-guest')).toMatchObject({ roomId: ROOM2 });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([]);
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);
  });

  it('the answer names the meeting and request it is for', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    const requestId = requestOf('s-guest');
    await call(hostSock, 'knock-respond', { socketId: 's-guest', requestId, admit: true });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: true, roomId: ROOM, requestId }]);
  });

  it('an answer naming an older request is refused, even from the same meeting', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    const stale = requestOf('s-guest');
    await call(guestSock, 'knock', { roomId: ROOM }); // the guest re-asked
    const ack = await call(hostSock, 'knock-respond', { socketId: 's-guest', requestId: stale, admit: false });
    expect(ack.error).toMatch(/no longer waiting/i);
    expect(listKnocks(ROOM)).toHaveLength(1);
    expect(sent(io, 's-guest', 'knock-result')).toEqual([]);
  });

  it('an answer without a request id is refused', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    expect((await call(hostSock, 'knock-respond', { socketId: 's-guest', admit: true })).error).toBeTruthy();
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);
  });

  it('cancelling while the room lookup is pending stops the knock being queued', async () => {
    vi.mocked(Room.findOne).mockReturnValueOnce({ select: () => ({ lean: async () => {
      guestSock.handlers['knock-cancel']();
      return { admin: 'u-host', active: true };
    } }) });
    const ack = await call(guestSock, 'knock', { roomId: ROOM });
    expect(ack.error).toMatch(/cancel/i);
    expect(listKnocks(ROOM)).toEqual([]);
  });

  it('a cancel naming an older request leaves the current one waiting', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    const stale = requestOf('s-guest');
    await call(guestSock, 'knock', { roomId: ROOM2 });
    guestSock.handlers['knock-cancel']({ requestId: stale });
    expect(findKnock('s-guest')).toMatchObject({ roomId: ROOM2 });
    guestSock.handlers['knock-cancel']({ requestId: requestOf('s-guest') });
    expect(findKnock('s-guest')).toBeNull();
  });

  it('unlocking admits each waiting request by id', async () => {
    await call(guestSock, 'knock', { roomId: ROOM });
    const requestId = requestOf('s-guest');
    await call(hostSock, 'room-lock', { locked: false });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: true, roomId: ROOM, requestId }]);
  });

  it('refuses a knock on an ended meeting', async () => {
    vi.mocked(Room.findOne).mockReturnValueOnce({ select: () => ({ lean: async () => ({ admin: 'u-host', active: false }) }) });
    expect((await call(guestSock, 'knock', { roomId: ROOM })).error).toMatch(/ended/i);
    expect(listKnocks(ROOM)).toEqual([]);
  });
});

describe('locking while breakout rooms are open', () => {
  it('keeps everyone in the breakout session admitted to the main room', async () => {
    const CHILD = 'chi-ldro-oma';
    openBreakouts(ROOM, [{ roomId: CHILD, name: 'Room 1' }], { 'u-assigned': CHILD });
    addUser(CHILD, 's-in-child', { id: 'u-in-child', name: 'Joined later' });

    expect((await call(hostSock, 'room-lock', { locked: true })).ok).toBe(true);

    expect(canEnter(ROOM, 'u-assigned', false)).toBe(true);
    expect(canEnter(ROOM, 'u-in-child', false)).toBe(true);
    expect(canEnter(ROOM, 'u-stranger', false)).toBe(false);
  });
});

describe('snapshot', () => {
  it('admins get the lock state and waiting list on join; guests only the lock state', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    await emitAccessSnapshot(hostSock, ROOM);
    expect(hostSock.emit).toHaveBeenCalledWith('room-lock-state', { locked: true });
    expect(hostSock.emit).toHaveBeenCalledWith('knock-pending', [expect.objectContaining({ socketId: 's-guest' })]);

    const other = makeSocket({ id: 'u-o', name: 'O' }, 's-o');
    await emitAccessSnapshot(other, ROOM);
    expect(other.emit).not.toHaveBeenCalledWith('knock-pending', expect.anything());
  });
});

describe('unlocking', () => {
  it('lets everyone waiting straight in', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    const requestId = requestOf('s-guest');
    await call(hostSock, 'room-lock', { locked: false });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: true, roomId: ROOM, requestId }]);
  });
});

describe('attendance report', () => {
  it('the admin gets every attendee with time spent; others are refused', async () => {
    const { recordJoin, clearAttendance } = await import('../src/rooms/attendance.js');
    recordJoin(ROOM, { id: 'u-host', name: 'Hana', email: 'h@x.io' }, Date.now() - 60_000);
    try {
      const ack = await call(hostSock, 'attendance-report', {});
      expect(ack.ok).toBe(true);
      expect(ack.rows[0]).toMatchObject({ name: 'Hana', email: 'h@x.io', present: true });
      expect(ack.rows[0].totalMs).toBeGreaterThanOrEqual(60_000);

      addUser(ROOM, 's-guest', guest);
      expect((await call(guestSock, 'attendance-report', {})).error).toMatch(/admin/i);
    } finally {
      clearAttendance(ROOM);
    }
  });
});

describe('host controls', () => {
  it('the admin changes the room policy and everyone is told; others cannot', async () => {
    const { clearPolicy } = await import('../src/rooms/room-policy.js');
    try {
      const ack = await call(hostSock, 'room-policy-set', { allowScreenShare: false });
      expect(ack).toEqual({ ok: true, policy: { allowChat: true, allowScreenShare: false, allowReactions: true } });
      expect(sent(io, ROOM, 'room-policy')).toEqual([{ allowChat: true, allowScreenShare: false, allowReactions: true }]);

      addUser(ROOM, 's-guest', guest);
      expect((await call(guestSock, 'room-policy-set', { allowChat: false })).error).toMatch(/admin/i);

      await emitAccessSnapshot(guestSock, ROOM);
      expect(guestSock.emit).toHaveBeenCalledWith('room-policy', expect.objectContaining({ allowScreenShare: false }));
    } finally {
      clearPolicy(ROOM);
    }
  });
});
