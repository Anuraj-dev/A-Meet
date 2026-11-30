// Input validation + per-peer resource caps for the SFU signaling handlers.
// The socket layer used to accept any non-empty string as a roomId and let
// mediasoup lazily mint a real Router for it, with no per-peer transport/producer
// ceiling — an authenticated peer could exhaust worker resources (DoS). These
// tests pin the guard: roomId must match the REST room-code format AND exist as
// an active room before a Router is created, every SFU payload is schema-checked,
// and transports/producers are capped per peer.
//
// Same capture-and-invoke harness as the other sfu-handlers tests: a fake socket
// records each `.on(event, cb)`; we invoke the captured callbacks and assert
// external effects (acks, and whether mediasoup/store functions were called).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/sfu/sfu-rooms.js', () => ({
  getOrCreateRoom: vi.fn(),
  getRoom: vi.fn(),
  addPeer: vi.fn(),
  getPeer: vi.fn(),
  listOtherProducers: vi.fn(),
  removePeer: vi.fn(),
  closeRoomIfEmpty: vi.fn(),
}));
vi.mock('../src/models/Room.js', () => ({
  Room: { findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { registerSfuHandlers } from '../src/socket/sfu-handlers.js';
import {
  getOrCreateRoom, getRoom, getPeer, listOtherProducers, addPeer, closeRoomIfEmpty, removePeer,
} from '../src/sfu/sfu-rooms.js';
import { Room } from '../src/models/Room.js';
import { roomQuery } from './helpers/room-query.js';
import { clearAccess, setLocked } from '../src/rooms/room-access.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { forgetEnded, markMeetingEnded } from '../src/rooms/ended-meetings.js';
import { clearBreakouts, openBreakouts } from '../src/rooms/breakout-manager.js';
import {
  MAX_TRANSPORTS_PER_PEER, MAX_PRODUCERS_PER_PEER, MAX_CONSUMERS_PER_PEER,
} from '../src/sfu/config.js';

// A well-formed Google Meet-style code (xxx-xxxx-xxx), matching the REST layer.
const ROOM = 'abc-defg-hij';

function setup({ socketId = 'caller-sock', hooks } = {}) {
  const handlers = {};
  const socketEmits = [];
  const socket = {
    id: socketId,
    user: { id: 'user-1', name: 'Caller' },
    on: vi.fn((event, cb) => { handlers[event] = cb; }),
    join: vi.fn(),
    leave: vi.fn(),
    emit: vi.fn(),
    to: vi.fn((target) => ({ emit: (event, payload) => socketEmits.push({ target, event, payload }) })),
  };
  const io = {
    to: vi.fn(() => ({ emit: vi.fn() })),
    in: vi.fn(() => ({ emit: vi.fn() })),
    sockets: { sockets: { get: vi.fn() } },
  };
  registerSfuHandlers(io, socket, hooks);
  return { handlers, socket, io, socketEmits };
}

function makeRoom() {
  const transport = {
    id: `trans-${Math.random()}`,
    iceParameters: {}, iceCandidates: [], dtlsParameters: {},
    on: vi.fn(),
    produce: vi.fn(),
    close: vi.fn(),
  };
  const router = {
    rtpCapabilities: { codecs: [] },
    createWebRtcTransport: vi.fn().mockResolvedValue(transport),
    createAudioLevelObserver: vi.fn(),
  };
  return { router, audioLevelObserver: {}, audioProducerToSocket: new Map(), peers: new Map() };
}

// Seed the socketRoom map by driving a successful join (valid + active room).
async function joinRoom(handlers, room) {
  Room.findOne.mockImplementation(() => roomQuery({ active: true, admin: 'user-1' }));
  getOrCreateRoom.mockResolvedValue(room);
  await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, vi.fn());
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SFU roomId validation before minting a Router', () => {
  it('rejects a malformed roomId and never mints a Router', async () => {
    const { handlers } = setup();
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: 'totally-not-a-code' }, cb);

    expect(getOrCreateRoom).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('rejects an empty roomId and never mints a Router', async () => {
    const { handlers } = setup();
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: '' }, cb);

    expect(getOrCreateRoom).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('rejects a well-formed code that does not exist in the DB', async () => {
    const { handlers } = setup();
    Room.findOne.mockImplementation(() => roomQuery(null));
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);

    expect(Room.findOne).toHaveBeenCalledWith({ roomId: ROOM });
    expect(getOrCreateRoom).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('rejects a room that exists but has ended (active:false)', async () => {
    const { handlers } = setup();
    Room.findOne.mockImplementation(() => roomQuery({ active: false }));
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);

    expect(getOrCreateRoom).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('accepts a valid, active room and mints the Router', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    Room.findOne.mockImplementation(() => roomQuery({ active: true }));
    getOrCreateRoom.mockResolvedValue(room);
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);

    expect(getOrCreateRoom).toHaveBeenCalledWith(ROOM);
    expect(cb).toHaveBeenCalledWith({ rtpCapabilities: room.router.rtpCapabilities });
  });

  it('normalizes an uppercased code to lowercase (mirrors the REST lookup)', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    Room.findOne.mockImplementation(() => roomQuery({ active: true }));
    getOrCreateRoom.mockResolvedValue(room);

    await handlers['sfu-get-rtp-capabilities']({ roomId: 'ABC-DEFG-HIJ' }, vi.fn());

    expect(Room.findOne).toHaveBeenCalledWith({ roomId: ROOM });
    expect(getOrCreateRoom).toHaveBeenCalledWith(ROOM);
  });
});

describe('SFU admission', () => {
  const PARENT = 'par-entm-eet';
  afterEach(() => { clearAccess(ROOM); clearAccess(PARENT); clearBreakouts(PARENT); });

  it('re-checks the lock after router creation and never registers a peer locked out meanwhile', async () => {
    const { handlers, socket } = setup();
    Room.findOne.mockImplementation(() => roomQuery({ active: true, admin: 'someone-else' }));
    getOrCreateRoom.mockImplementation(async () => {
      setLocked(ROOM, true, []); // the host locks while the router is being created
      return makeRoom();
    });
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);

    expect(cb).toHaveBeenCalledWith({ error: 'This meeting is locked' });
    expect(addPeer).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
    expect(closeRoomIfEmpty).toHaveBeenCalledWith(ROOM);
  });

  it('does not register a peer for a meeting ended while the router was created', async () => {
    const { handlers, socket } = setup();
    Room.findOne.mockImplementation(() => roomQuery({ active: true, admin: 'user-1' }));
    getOrCreateRoom.mockImplementation(async () => { markMeetingEnded(ROOM); return makeRoom(); });
    const cb = vi.fn();

    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);

    expect(cb).toHaveBeenCalledWith({ error: 'Meeting has ended' });
    expect(addPeer).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
    forgetEnded(ROOM);
  });

  it('does not register a socket that disconnected while the router was created', async () => {
    const { handlers, socket } = setup();
    Room.findOne.mockImplementation(() => roomQuery({ active: true }));
    getOrCreateRoom.mockImplementation(async () => { socket.disconnected = true; return makeRoom(); });

    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, vi.fn());

    expect(addPeer).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('a breakout child admits only users admitted to its locked parent', async () => {
    const docs = {
      [PARENT]: { active: true, admin: 'host-id', parentRoomId: null },
      [ROOM]: { active: true, admin: 'host-id', parentRoomId: PARENT },
    };
    Room.findOne.mockImplementation(({ roomId }) => roomQuery(docs[roomId] ?? null));
    getOrCreateRoom.mockResolvedValue(makeRoom());
    openBreakouts(PARENT, [{ roomId: ROOM, name: 'Room 1' }], { 'user-1': ROOM });
    setLocked(PARENT, true, []);

    const { handlers } = setup();
    const denied = vi.fn();
    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, denied);
    expect(denied).toHaveBeenCalledWith({ error: 'This meeting is locked' });
    expect(getOrCreateRoom).not.toHaveBeenCalled();

    setLocked(PARENT, true, ['user-1']);
    const allowed = vi.fn();
    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, allowed);
    expect(allowed).toHaveBeenCalledWith({ rtpCapabilities: expect.anything() });
  });

  it('a breakout child whose session closed is refused', async () => {
    Room.findOne.mockImplementation(({ roomId }) => roomQuery(roomId === ROOM
      ? { active: true, admin: 'user-1', parentRoomId: PARENT }
      : { active: true, admin: 'user-1', parentRoomId: null }));
    const { handlers } = setup();
    const cb = vi.fn();
    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);
    expect(cb).toHaveBeenCalledWith({ error: 'Meeting has ended' });
    expect(getOrCreateRoom).not.toHaveBeenCalled();
  });
});

describe('one meeting per socket on the media path', () => {
  const OTHER = 'oth-erme-eet';
  afterEach(() => removeUser('caller-sock'));

  it('entering another meeting releases the old media peer and fully leaves the old meeting', async () => {
    const leaveMeeting = vi.fn(() => removeUser('caller-sock'));
    const { handlers, socket, socketEmits } = setup({ hooks: { leaveMeeting } });
    Room.findOne.mockImplementation(() => roomQuery({ active: true, admin: 'user-1' }));
    getOrCreateRoom.mockResolvedValue(makeRoom());
    addUser(OTHER, 'caller-sock', socket.user);
    await handlers['sfu-get-rtp-capabilities']({ roomId: OTHER }, vi.fn());

    const cb = vi.fn();
    await handlers['sfu-get-rtp-capabilities']({ roomId: ROOM }, cb);

    expect(cb).toHaveBeenCalledWith({ rtpCapabilities: expect.anything() });
    expect(leaveMeeting).toHaveBeenCalledTimes(1);
    expect(removePeer).toHaveBeenCalledWith(OTHER, 'caller-sock');
    expect(socketEmits).toContainEqual({ target: OTHER, event: 'sfu-peer-left', payload: { socketId: 'caller-sock' } });
    expect(socket.leave).toHaveBeenCalledWith(OTHER);
    expect(addPeer).toHaveBeenLastCalledWith(ROOM, 'caller-sock', socket.user);
  });

  it('entering the meeting the socket is already in leaves nothing', async () => {
    const leaveMeeting = vi.fn();
    const { handlers, socket } = setup({ hooks: { leaveMeeting } });
    addUser(ROOM, 'caller-sock', socket.user);
    await joinRoom(handlers, makeRoom());
    expect(leaveMeeting).not.toHaveBeenCalled();
    expect(removePeer).not.toHaveBeenCalled();
  });
});

describe('SFU payload schema validation', () => {
  it('sfu-produce rejects an unknown media kind', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    const peer = { transports: new Map([['t1', {}]]), producers: new Map() };
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-produce']({ transportId: 't1', kind: 'hologram', rtpParameters: {} }, cb);

    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('sfu-consume rejects a missing producerId', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue({ transports: new Map(), consumers: new Map() });
    const cb = vi.fn();

    await handlers['sfu-consume']({ transportId: 't1', rtpCapabilities: {} }, cb);

    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('sfu-create-transport rejects a non-string direction before touching the router', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    const peer = { transports: new Map(), producers: new Map() };
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-create-transport']({ direction: 42 }, cb);

    expect(room.router.createWebRtcTransport).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });
});

describe('SFU per-peer resource caps (DoS guard)', () => {
  it('caps transports per peer', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    // Peer already at the cap.
    const peer = { transports: new Map(), producers: new Map() };
    for (let i = 0; i < MAX_TRANSPORTS_PER_PEER; i++) peer.transports.set(`t${i}`, {});
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-create-transport']({ direction: 'send' }, cb);

    expect(room.router.createWebRtcTransport).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('caps producers per peer', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    const transport = { id: 't1', produce: vi.fn().mockResolvedValue({ id: 'p', kind: 'video', appData: {}, on: vi.fn() }) };
    const peer = { transports: new Map([['t1', transport]]), producers: new Map() };
    for (let i = 0; i < MAX_PRODUCERS_PER_PEER; i++) peer.producers.set(`p${i}`, {});
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-produce']({ transportId: 't1', kind: 'video', rtpParameters: {}, appData: {} }, cb);

    expect(transport.produce).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('caps consumers per peer', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    room.router.canConsume = vi.fn().mockReturnValue(true);
    const transport = { id: 't1', consume: vi.fn() };
    const consumers = new Map();
    // Distinct producerIds so the duplicate guard never fires — only the cap does.
    for (let i = 0; i < MAX_CONSUMERS_PER_PEER; i++) consumers.set(`c${i}`, { producerId: `p${i}` });
    const peer = { transports: new Map([['t1', transport]]), consumers };
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-consume']({ transportId: 't1', producerId: 'brand-new', rtpCapabilities: {} }, cb);

    expect(transport.consume).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });
});

describe('SFU duplicate-consume guard', () => {
  it('rejects a second consume of a producer the peer already consumes', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    room.router.canConsume = vi.fn().mockReturnValue(true);
    const transport = { id: 't1', consume: vi.fn() };
    // The peer already holds a live consumer for prod-dup.
    const peer = {
      transports: new Map([['t1', transport]]),
      consumers: new Map([['existing', { producerId: 'prod-dup' }]]),
    };
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-consume']({ transportId: 't1', producerId: 'prod-dup', rtpCapabilities: {} }, cb);

    expect(transport.consume).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('allows re-consuming a producer whose previous consumer is closed', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    room.router.canConsume = vi.fn().mockReturnValue(true);
    const consumer = {
      id: 'c2', producerId: 'prod-dup', kind: 'video', rtpParameters: {}, on: vi.fn(),
    };
    const transport = { id: 't1', consume: vi.fn().mockResolvedValue(consumer) };
    // A stale, already-closed consumer for the same producer must not block a
    // legitimate re-consume (e.g. after the client tore down and re-subscribed).
    const peer = {
      transports: new Map([['t1', transport]]),
      consumers: new Map([['stale', { producerId: 'prod-dup', closed: true }]]),
    };
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);
    const cb = vi.fn();

    await handlers['sfu-consume']({ transportId: 't1', producerId: 'prod-dup', rtpCapabilities: {} }, cb);

    expect(transport.consume).toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.not.objectContaining({ error: expect.any(String) }));
  });
});

describe('SFU transport-cap slot release on close/failure', () => {
  it('frees a transport slot when the transport fails, so a recreated one is allowed', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    const listeners = {}; // event → handler, captured from transport.on(...)
    const createdTransport = {
      id: 'trans-fail', iceParameters: {}, iceCandidates: [], dtlsParameters: {},
      on: vi.fn((event, cb) => { listeners[event] = cb; }),
      close: vi.fn(),
    };
    room.router.createWebRtcTransport = vi.fn().mockResolvedValue(createdTransport);
    // Peer is one slot below the cap; the first create fills the last slot.
    const peer = { transports: new Map(), producers: new Map() };
    for (let i = 0; i < MAX_TRANSPORTS_PER_PEER - 1; i++) peer.transports.set(`stale${i}`, {});
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);

    await handlers['sfu-create-transport']({ direction: 'recv' }, vi.fn());
    expect(peer.transports.has('trans-fail')).toBe(true);
    expect(peer.transports.size).toBe(MAX_TRANSPORTS_PER_PEER);

    // The transport dies (DTLS failed) — its slot must be released.
    listeners.dtlsstatechange?.('failed');
    expect(peer.transports.has('trans-fail')).toBe(false);
    expect(peer.transports.size).toBe(MAX_TRANSPORTS_PER_PEER - 1);
  });

  it('frees a transport slot on routerclose', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    const listeners = {};
    const createdTransport = {
      id: 'trans-rc', iceParameters: {}, iceCandidates: [], dtlsParameters: {},
      on: vi.fn((event, cb) => { listeners[event] = cb; }),
      close: vi.fn(),
    };
    room.router.createWebRtcTransport = vi.fn().mockResolvedValue(createdTransport);
    const peer = { transports: new Map(), producers: new Map() };
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue(peer);

    await handlers['sfu-create-transport']({ direction: 'send' }, vi.fn());
    expect(peer.transports.has('trans-rc')).toBe(true);

    listeners.routerclose?.();
    expect(peer.transports.has('trans-rc')).toBe(false);
  });
});

describe('SFU get-producers schema validation', () => {
  it('rejects a malformed (non-object) payload without listing producers', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    getPeer.mockReturnValue({ transports: new Map() });
    const cb = vi.fn();

    await handlers['sfu-get-producers']('not-an-object', cb);

    expect(listOtherProducers).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });

  it('accepts an empty payload and returns the producer list', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    listOtherProducers.mockReturnValue([{ producerId: 'p1' }]);
    await joinRoom(handlers, room);
    getRoom.mockReturnValue(room);
    const cb = vi.fn();

    await handlers['sfu-get-producers'](undefined, cb);

    expect(cb).toHaveBeenCalledWith([{ producerId: 'p1' }]);
  });
});

describe('sfu-pause-consumer (data saver)', () => {
  it('pauses one of the caller\'s own consumers', async () => {
    const { handlers } = setup();
    const room = makeRoom();
    await joinRoom(handlers, room);
    const consumer = { pause: vi.fn().mockResolvedValue(undefined) };
    getPeer.mockReturnValue({ consumers: new Map([['c1', consumer]]) });
    const cb = vi.fn();

    await handlers['sfu-pause-consumer']({ consumerId: 'c1' }, cb);

    expect(consumer.pause).toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith({ paused: true });
  });

  it('errors for a consumer the caller does not own and validates the payload', async () => {
    const { handlers } = setup();
    await joinRoom(handlers, makeRoom());
    getPeer.mockReturnValue({ consumers: new Map() });
    const cb = vi.fn();
    await handlers['sfu-pause-consumer']({ consumerId: 'someone-elses' }, cb);
    expect(cb).toHaveBeenCalledWith({ error: 'consumer not found' });

    getPeer.mockClear();
    const bad = vi.fn();
    await handlers['sfu-pause-consumer']({ consumerId: 42 }, bad);
    // Validation-specific: the schema names the bad field, and the consumer
    // lookup never runs (so "consumer not found" can't mask a missing check).
    expect(bad).toHaveBeenCalledWith({ error: expect.stringMatching(/consumerId/) });
    expect(bad).not.toHaveBeenCalledWith({ error: 'consumer not found' });
    expect(getPeer).not.toHaveBeenCalled();
  });
});

describe('SFU events sent without an acknowledgement', () => {
  // Socket.IO events may arrive without an ack. The error path must not throw
  // (an unhandled rejection takes the whole process down).
  it.each([
    ['sfu-pause-consumer', { consumerId: 42 }],
    ['sfu-resume-consumer', {}],
    ['sfu-create-transport', { direction: 'sideways' }],
    ['sfu-get-rtp-capabilities', { roomId: 'nope' }],
    ['sfu-get-producers', 'junk'],
  ])('%s with no callback resolves without throwing', async (event, payload) => {
    const { handlers } = setup();
    await expect(Promise.resolve(handlers[event](payload))).resolves.not.toThrow();
  });

  it('an ack passed as the only argument still receives the response', async () => {
    const { handlers } = setup();
    listOtherProducers.mockReturnValue([]);
    const cb = vi.fn();
    await handlers['sfu-get-producers'](cb);
    expect(cb).toHaveBeenCalledWith([]);
  });
});
