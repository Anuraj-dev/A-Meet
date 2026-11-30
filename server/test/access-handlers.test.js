import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/models/Room.js', () => ({ Room: { findOne: vi.fn() } }));
vi.mock('../src/config/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }));

import { registerAccessHandlers, emitAccessSnapshot, mayJoinRoom } from '../src/socket/access-handlers.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { clearAccess, isLocked } from '../src/rooms/room-access.js';
import { Room } from '../src/models/Room.js';

const ROOM = 'abc-defg-hij';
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
const sent = (io, target, event) => io.emits.filter((e) => e.target === target && e.event === event).map((e) => e.payload);

let io; let hostSock; let guestSock;
beforeEach(() => {
  vi.mocked(Room.findOne).mockReturnValue({ select: () => ({ lean: async () => ({ admin: 'u-host', active: true }) }) });
  io = makeIo();
  hostSock = makeSocket(host, 's-host');
  guestSock = makeSocket(guest, 's-guest');
  registerAccessHandlers(io, hostSock);
  registerAccessHandlers(io, guestSock);
  addUser(ROOM, 's-host', host);
});
afterEach(() => { removeUser('s-host'); removeUser('s-guest'); clearAccess(ROOM); });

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
    expect(await call(guestSock, 'knock', { roomId: ROOM })).toEqual({ ok: true, status: 'waiting' });
    const pending = sent(io, 's-host', 'knock-pending').at(-1);
    expect(pending).toEqual([expect.objectContaining({ socketId: 's-guest', user: expect.objectContaining({ name: 'Gus' }) })]);
  });

  it('the admin admits: guest is told and may now join', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);

    expect((await call(hostSock, 'knock-respond', { socketId: 's-guest', admit: true })).ok).toBe(true);
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: true }]);
    expect(await mayJoinRoom(ROOM, guest)).toBe(true);
    expect(sent(io, 's-host', 'knock-pending').at(-1)).toEqual([]);
  });

  it('the admin denies', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    await call(guestSock, 'knock', { roomId: ROOM });
    await call(hostSock, 'knock-respond', { socketId: 's-guest', admit: false });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: false }]);
    expect(await mayJoinRoom(ROOM, guest)).toBe(false);
  });

  it('non-admins cannot answer knocks', async () => {
    await call(hostSock, 'room-lock', { locked: true });
    const intruder = makeSocket({ id: 'u-x', name: 'X' }, 's-x');
    registerAccessHandlers(io, intruder);
    await call(guestSock, 'knock', { roomId: ROOM });
    expect((await call(intruder, 'knock-respond', { socketId: 's-guest', admit: true })).error).toBeTruthy();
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
    await call(hostSock, 'room-lock', { locked: false });
    expect(sent(io, 's-guest', 'knock-result')).toEqual([{ admitted: true }]);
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
