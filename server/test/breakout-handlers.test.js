import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/models/Room.js', () => ({ Room: { findOne: vi.fn(), updateMany: vi.fn(async () => ({})) } }));
vi.mock('../src/controllers/room.controller.js', () => ({ createUniqueRoom: vi.fn() }));
vi.mock('../src/config/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }));

import { registerBreakoutHandlers, emitBreakoutSnapshot } from '../src/socket/breakout-handlers.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { clearBreakouts, getBreakouts } from '../src/rooms/breakout-manager.js';
import { Room } from '../src/models/Room.js';
import { createUniqueRoom } from '../src/controllers/room.controller.js';
import { forgetEnded, isMeetingEnded, markMeetingEnded } from '../src/rooms/ended-meetings.js';
import { socketRateLimiter } from '../src/socket/rate-limit.js';
import { env } from '../src/config/env.js';

const MAIN = 'mai-nmee-tng';
const host = { id: 'u-host', name: 'Hana' };
const p1 = { id: 'u-1', name: 'One' };
const p2 = { id: 'u-2', name: 'Two' };
const p3 = { id: 'u-3', name: 'Three' };

function makeIo() {
  const emits = [];
  return { emits, to: (target) => ({ emit: (event, payload) => emits.push({ target, event, payload }) }) };
}
function makeSocket(user, id) {
  const handlers = {};
  return { id, user, handlers, on: (e, cb) => { handlers[e] = cb; }, emit: vi.fn() };
}
const call = (sock, event, payload) => new Promise((resolve) => sock.handlers[event](payload, resolve));
const sent = (io, event) => io.emits.filter((e) => e.event === event);

let io; let hostSock; let guestSock; let created;
beforeEach(() => {
  vi.clearAllMocks();
  created = 0;
  vi.mocked(Room.findOne).mockImplementation(({ roomId }) => ({
    select: () => ({ lean: async () => ({ roomId, admin: 'u-host', title: 'Weekly', parentRoomId: roomId === MAIN ? null : MAIN }) }),
  }));
  vi.mocked(createUniqueRoom).mockImplementation(async (fields) => ({ roomId: `brk-room-${String(++created).padStart(3, '0')}`, ...fields }));
  io = makeIo();
  hostSock = makeSocket(host, 's-host');
  guestSock = makeSocket(p1, 's-1');
  registerBreakoutHandlers(io, hostSock);
  registerBreakoutHandlers(io, guestSock);
  // The limiter is keyed per user and outlives each test: start every test
  // with a full bucket so the suite never trips it by accumulation.
  for (const sock of [hostSock, guestSock]) {
    Object.assign(socketRateLimiter.getState(sock, 'chat'), { tokens: env.rateLimit.socket.chat.capacity, violations: 0 });
  }
  addUser(MAIN, 's-host', host);
  addUser(MAIN, 's-1', p1);
  addUser(MAIN, 's-2', p2);
  addUser(MAIN, 's-3', p3);
});
afterEach(() => {
  ['s-host', 's-1', 's-2', 's-3'].forEach(removeUser);
  clearBreakouts(MAIN);
});

describe('opening breakout rooms', () => {
  it('creates child meetings, assigns everyone but the host, and sends each person their room', async () => {
    const ack = await call(hostSock, 'breakout-open', { count: 2 });

    expect(ack.ok).toBe(true);
    expect(createUniqueRoom).toHaveBeenCalledTimes(2);
    expect(createUniqueRoom).toHaveBeenCalledWith(expect.objectContaining({
      host: 'u-host', admin: 'u-host', parentRoomId: MAIN, title: 'Weekly · Room 1',
    }));
    const assigned = sent(io, 'breakout-assigned');
    expect(assigned.map((e) => e.target).sort()).toEqual(['s-1', 's-2', 's-3']);
    expect(assigned[0].payload).toMatchObject({ parentRoomId: MAIN, roomId: expect.stringMatching(/^brk-room-/) });
    expect(ack.state.rooms).toHaveLength(2);
    expect(getBreakouts(MAIN).rooms).toHaveLength(2);
  });

  it('honours manual assignments', async () => {
    await call(hostSock, 'breakout-open', { count: 3, assignments: { 'u-1': 2, 'u-2': 2 } });
    const toRoom = Object.fromEntries(sent(io, 'breakout-assigned').map((e) => [e.target, e.payload.name]));
    expect(toRoom['s-1']).toBe('Room 3');
    expect(toRoom['s-2']).toBe('Room 3');
  });

  it('only the admin may open them', async () => {
    expect((await call(guestSock, 'breakout-open', { count: 2 })).error).toMatch(/admin/i);
    expect(createUniqueRoom).not.toHaveBeenCalled();
  });

  it('validates the room count and refuses a second session', async () => {
    expect((await call(hostSock, 'breakout-open', { count: 0 })).error).toMatch(/between 1 and 20/);
    expect((await call(hostSock, 'breakout-open', { count: 21 })).error).toMatch(/between 1 and 20/);
    await call(hostSock, 'breakout-open', { count: 1 });
    expect((await call(hostSock, 'breakout-open', { count: 1 })).error).toMatch(/already open/i);
  });
});

describe('opening breakout rooms safely', () => {
  it('two opens racing create only one session', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    vi.mocked(createUniqueRoom).mockImplementation(async (fields) => {
      await gate;
      return { roomId: `brk-room-${String(++created).padStart(3, '0')}`, ...fields };
    });

    const first = call(hostSock, 'breakout-open', { count: 2 });
    const second = await call(hostSock, 'breakout-open', { count: 2 });
    release();

    expect(second.error).toMatch(/already/i);
    expect((await first).ok).toBe(true);
    expect(createUniqueRoom).toHaveBeenCalledTimes(2);
    expect(getBreakouts(MAIN).rooms).toHaveLength(2);
  });

  it('a failed open ends the rooms it created and can be retried', async () => {
    vi.mocked(createUniqueRoom)
      .mockImplementationOnce(async (fields) => ({ roomId: 'brk-room-aaa', ...fields }))
      .mockImplementationOnce(async () => null);

    expect((await call(hostSock, 'breakout-open', { count: 2 })).error).toMatch(/could not/i);
    expect(Room.updateMany).toHaveBeenCalledWith({ roomId: { $in: ['brk-room-aaa'] } }, { $set: { active: false } });
    expect(getBreakouts(MAIN)).toBeNull();

    expect((await call(hostSock, 'breakout-open', { count: 1 })).ok).toBe(true);
  });

  it('a meeting that ends while its breakout rooms are being created gets no breakout session', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    vi.mocked(createUniqueRoom).mockImplementation(async (fields) => {
      await gate;
      return { roomId: `brk-room-${String(++created).padStart(3, '0')}`, ...fields };
    });
    const opening = call(hostSock, 'breakout-open', { count: 2 });
    markMeetingEnded(MAIN);
    release();
    try {
      expect((await opening).error).toMatch(/ended/i);
      expect(getBreakouts(MAIN)).toBeNull();
      expect(sent(io, 'breakout-assigned')).toHaveLength(0);
      // Every child room it created is deactivated and marked ended.
      const made = (await Promise.all(vi.mocked(createUniqueRoom).mock.results.map((r) => r.value))).map((d) => d.roomId);
      expect(made.length).toBeGreaterThan(0);
      expect(Room.updateMany).toHaveBeenCalledWith({ roomId: { $in: made } }, { $set: { active: false } });
      made.forEach((id) => expect(isMeetingEnded(id)).toBe(true));
    } finally {
      forgetEnded(MAIN); forgetEnded('brk-room-001'); forgetEnded('brk-room-002');
    }
  });

  it('a 200-character meeting title still yields valid child titles', async () => {
    const title = 'T'.repeat(200);
    vi.mocked(Room.findOne).mockImplementation(({ roomId }) => ({
      select: () => ({ lean: async () => ({ roomId, admin: 'u-host', title, parentRoomId: roomId === MAIN ? null : MAIN }) }),
    }));
    expect((await call(hostSock, 'breakout-open', { count: 2 })).ok).toBe(true);
    for (const [fields] of vi.mocked(createUniqueRoom).mock.calls) {
      expect(fields.title.length).toBeLessThanOrEqual(200);
      expect(fields.title).toMatch(/ · Room \d$/);
    }
  });
});

describe('running breakout rooms', () => {
  it('broadcasts a message to the main room and every breakout', async () => {
    const { state } = await call(hostSock, 'breakout-open', { count: 2 });
    await call(hostSock, 'breakout-broadcast', { text: '5 minutes left' });
    const targets = sent(io, 'breakout-message').map((e) => e.target).sort();
    expect(targets).toEqual([MAIN, ...state.rooms.map((r) => r.roomId)].sort());
    expect(sent(io, 'breakout-message')[0].payload).toEqual({ from: 'Hana', text: '5 minutes left' });
  });

  it('closing sends everyone back and ends the child meetings', async () => {
    const { state } = await call(hostSock, 'breakout-open', { count: 2 });
    expect((await call(hostSock, 'breakout-close', {})).ok).toBe(true);
    const closed = sent(io, 'breakout-closed');
    expect(closed.map((e) => e.target).sort()).toEqual(state.rooms.map((r) => r.roomId).sort());
    expect(closed[0].payload).toEqual({ parentRoomId: MAIN });
    expect(Room.updateMany).toHaveBeenCalledWith({ roomId: { $in: state.rooms.map((r) => r.roomId) } }, { $set: { active: false } });
    expect(getBreakouts(MAIN)).toBeNull();
  });

  it('closing marks the child meetings ended before the database write lands', async () => {
    const { state } = await call(hostSock, 'breakout-open', { count: 1 });
    const child = state.rooms[0].roomId;
    let endedWhenWritten;
    vi.mocked(Room.updateMany).mockImplementationOnce(async () => { endedWhenWritten = isMeetingEnded(child); return {}; });
    await call(hostSock, 'breakout-close', {});
    expect(endedWhenWritten).toBe(true);
    forgetEnded(child);
  });

  it('a close whose database write fails keeps the session so it can be retried', async () => {
    const { state } = await call(hostSock, 'breakout-open', { count: 1 });
    vi.mocked(Room.updateMany).mockRejectedValueOnce(new Error('db down'));

    expect((await call(hostSock, 'breakout-close', {})).error).toBeTruthy();
    expect(getBreakouts(MAIN)).not.toBeNull();

    expect((await call(hostSock, 'breakout-close', {})).ok).toBe(true);
    expect(getBreakouts(MAIN)).toBeNull();
    forgetEnded(state.rooms[0].roomId);
  });

  it('the host can manage them from inside a breakout room', async () => {
    const { state } = await call(hostSock, 'breakout-open', { count: 1 });
    removeUser('s-host');
    addUser(state.rooms[0].roomId, 's-host', host);
    expect((await call(hostSock, 'breakout-close', {})).ok).toBe(true);
    removeUser('s-host');
  });

  it('admins joining any room get the live overview with members', async () => {
    const { state } = await call(hostSock, 'breakout-open', { count: 1 });
    const child = state.rooms[0].roomId;
    removeUser('s-1');
    addUser(child, 's-1', p1);
    await emitBreakoutSnapshot(hostSock, MAIN);
    const [overview] = hostSock.emit.mock.calls.find(([e]) => e === 'breakout-state').slice(1);
    expect(overview.active).toBe(true);
    expect(overview.rooms[0].members).toEqual([{ id: 'u-1', name: 'One' }]);
  });
});
