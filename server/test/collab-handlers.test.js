// socket/collab-handlers — polls + Q&A wiring. Real managers and room-manager;
// the Room model / admin check are mocked. A fake io records per-socket emits
// so tests can assert each recipient gets their own tailored view.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/models/Room.js', () => ({ Room: { findOne: vi.fn() } }));
vi.mock('../src/rooms/room-admin.js', () => ({ isRoomAdmin: vi.fn(() => false) }));
vi.mock('../src/config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { registerCollabHandlers, emitCollabSnapshot, clearCollabState } from '../src/socket/collab-handlers.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { Room } from '../src/models/Room.js';
import { isRoomAdmin } from '../src/rooms/room-admin.js';

const ROOM = 'collab-room';
const alice = { id: 'u-alice', name: 'Alice', avatar: '' };
const bob = { id: 'u-bob', name: 'Bob', avatar: '' };

function makeIo() {
  const emits = [];
  return {
    emits,
    to: vi.fn((target) => ({ emit: (event, payload) => emits.push({ target, event, payload }) })),
  };
}

function makeSocket(user, id) {
  const handlers = {};
  return {
    id, user, handlers,
    on: vi.fn((event, cb) => { handlers[event] = cb; }),
    emit: vi.fn(),
  };
}

let io; let aliceSock; let bobSock;
beforeEach(() => {
  vi.mocked(Room.findOne).mockReturnValue({ select: () => ({ lean: async () => ({ host: 'u-alice' }) }) });
  vi.mocked(isRoomAdmin).mockImplementation((_room, userId) => userId === 'u-alice');
  io = makeIo();
  aliceSock = makeSocket(alice, 's-alice');
  bobSock = makeSocket(bob, 's-bob');
  registerCollabHandlers(io, aliceSock);
  registerCollabHandlers(io, bobSock);
  addUser(ROOM, 's-alice', alice);
  addUser(ROOM, 's-bob', bob);
});
afterEach(() => {
  removeUser('s-alice'); removeUser('s-bob');
  clearCollabState(ROOM);
});

const call = (sock, event, payload) => new Promise((resolve) => { sock.handlers[event](payload, resolve); });
const sentTo = (target, event) => io.emits.filter((e) => e.target === target && e.event === event).map((e) => e.payload);

describe('polls over sockets', () => {
  it('creates a poll and fans out a tailored update to every socket', async () => {
    const ack = await call(bobSock, 'poll-create', { question: 'Tea or coffee?', options: ['Tea', 'Coffee'] });

    expect(ack.ok).toBe(true);
    expect(ack.poll.question).toBe('Tea or coffee?');
    expect(sentTo('s-alice', 'poll-update')).toHaveLength(1);
    expect(sentTo('s-bob', 'poll-update')).toHaveLength(1);
  });

  it('each voter sees only their own myVote', async () => {
    const { poll } = await call(aliceSock, 'poll-create', { question: 'Q', options: ['A', 'B'] });
    await call(bobSock, 'poll-vote', { pollId: poll.id, optionId: poll.options[1].id });

    expect(sentTo('s-bob', 'poll-update').at(-1).myVote).toBe(poll.options[1].id);
    expect(sentTo('s-alice', 'poll-update').at(-1).myVote).toBeNull();
    expect(sentTo('s-alice', 'poll-update').at(-1).totalVotes).toBe(1);
  });

  it('returns validation errors in the ack', async () => {
    const ack = await call(aliceSock, 'poll-create', { question: '', options: [] });
    expect(ack.error).toMatch(/question/i);
  });

  it('lets the admin end someone else\'s poll', async () => {
    const { poll } = await call(bobSock, 'poll-create', { question: 'Q', options: ['A', 'B'] });
    const ack = await call(aliceSock, 'poll-close', { pollId: poll.id });
    expect(ack.poll.closed).toBe(true);
  });

  it('rejects events from sockets that are not in a room', async () => {
    const stranger = makeSocket({ id: 'u-x', name: 'X' }, 's-x');
    registerCollabHandlers(io, stranger);
    const ack = await call(stranger, 'poll-create', { question: 'Q', options: ['A', 'B'] });
    expect(ack.error).toMatch(/room/i);
  });
});

describe('Q&A over sockets', () => {
  it('anonymous questions reach peers without an author', async () => {
    await call(bobSock, 'qa-ask', { text: 'Is this recorded?', anonymous: true });

    const toAlice = sentTo('s-alice', 'qa-update').at(-1);
    expect(toAlice).toMatchObject({ text: 'Is this recorded?', author: null, mine: false });
    expect(sentTo('s-bob', 'qa-update').at(-1).mine).toBe(true);
  });

  it('upvote, pin and answer flow', async () => {
    const { question } = await call(bobSock, 'qa-ask', { text: 'Roadmap?' });
    await call(aliceSock, 'qa-upvote', { id: question.id });
    expect(sentTo('s-alice', 'qa-update').at(-1)).toMatchObject({ upvotes: 1, upvotedByMe: true });

    expect((await call(bobSock, 'qa-pin', { id: question.id, pinned: true })).error).toMatch(/admin/i);
    expect((await call(aliceSock, 'qa-pin', { id: question.id, pinned: true })).question.pinned).toBe(true);
    expect((await call(aliceSock, 'qa-answer', { id: question.id, answered: true })).question.answered).toBe(true);
  });

  it('delete broadcasts a removal', async () => {
    const { question } = await call(bobSock, 'qa-ask', { text: 'Oops' });
    const ack = await call(bobSock, 'qa-delete', { id: question.id });
    expect(ack.ok).toBe(true);
    expect(sentTo(ROOM, 'qa-removed')).toEqual([{ id: question.id }]);
  });
});

describe('snapshots', () => {
  it('a joining socket receives polls and questions tailored to it', async () => {
    const { poll } = await call(aliceSock, 'poll-create', { question: 'Q', options: ['A', 'B'] });
    await call(bobSock, 'poll-vote', { pollId: poll.id, optionId: poll.options[0].id });
    await call(bobSock, 'qa-ask', { text: 'Hi?' });

    emitCollabSnapshot(bobSock, ROOM);

    const [polls] = bobSock.emit.mock.calls.find(([e]) => e === 'poll-snapshot').slice(1);
    expect(polls[0].myVote).toBe(poll.options[0].id);
    const [questions] = bobSock.emit.mock.calls.find(([e]) => e === 'qa-snapshot').slice(1);
    expect(questions[0].mine).toBe(true);
  });
});
