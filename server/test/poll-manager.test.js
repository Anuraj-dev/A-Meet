import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPolls, closePoll, createPoll, listPolls, pollForUser, votePoll,
} from '../src/socket/poll-manager.js';

const ROOM = 'poll-room';
const alice = { id: 'u-alice', name: 'Alice', avatar: '' };
const bob = { id: 'u-bob', name: 'Bob', avatar: '' };

afterEach(() => clearPolls(ROOM));

function make(overrides = {}) {
  const result = createPoll(ROOM, alice, { question: 'Lunch?', options: ['Pizza', 'Sushi'], ...overrides }, 1000);
  if (result.error) throw new Error(result.error);
  return result.poll;
}

describe('poll manager', () => {
  it('creates a poll with trimmed question and options', () => {
    const poll = make({ question: '  Lunch?  ', options: [' Pizza ', 'Sushi'] });
    const view = pollForUser(poll, alice.id);

    expect(view).toMatchObject({
      question: 'Lunch?', createdBy: { id: 'u-alice', name: 'Alice' }, createdAt: 1000,
      closed: false, anonymous: false, totalVotes: 0, myVote: null,
    });
    expect(view.options.map((o) => o.text)).toEqual(['Pizza', 'Sushi']);
  });

  it.each([
    [{ question: '   ' }, /question/i],
    [{ options: ['Only one'] }, /at least 2/i],
    [{ options: ['A', ' ', 'B'] }, /empty/i],
    [{ options: ['A', 'a'] }, /duplicate/i],
    [{ options: Array.from({ length: 11 }, (_, i) => `O${i}`) }, /at most 10/i],
    [{ question: 'x'.repeat(301) }, /300/],
    [{ options: ['A', 'b'.repeat(121)] }, /120/],
    [{ options: 'nope' }, /options/i],
  ])('rejects invalid input %#', (overrides, message) => {
    const result = createPoll(ROOM, alice, { question: 'Q', options: ['A', 'B'], ...overrides });
    expect(result.error).toMatch(message);
  });

  it('counts one vote per user and lets them change it', () => {
    const poll = make();
    const [pizza, sushi] = poll.options;

    votePoll(ROOM, bob, { pollId: poll.id, optionId: pizza.id });
    votePoll(ROOM, alice, { pollId: poll.id, optionId: pizza.id });
    const changed = votePoll(ROOM, bob, { pollId: poll.id, optionId: sushi.id });

    const view = pollForUser(changed.poll, bob.id);
    expect(view.totalVotes).toBe(2);
    expect(view.options.map((o) => o.votes)).toEqual([1, 1]);
    expect(view.myVote).toBe(sushi.id);
    expect(pollForUser(changed.poll, alice.id).myVote).toBe(pizza.id);
  });

  it('lists voter names on open polls but hides them on anonymous ones', () => {
    const open = make();
    votePoll(ROOM, bob, { pollId: open.id, optionId: open.options[0].id });
    expect(pollForUser(open, alice.id).options[0].voters).toEqual([{ id: 'u-bob', name: 'Bob' }]);

    const anon = make({ anonymous: true });
    votePoll(ROOM, bob, { pollId: anon.id, optionId: anon.options[0].id });
    const view = pollForUser(anon, alice.id);
    expect(view.options[0].votes).toBe(1);
    expect(view.options[0].voters).toBeUndefined();
  });

  it('rejects votes for unknown polls/options and on closed polls', () => {
    const poll = make();
    expect(votePoll(ROOM, bob, { pollId: 'nope', optionId: 'x' }).error).toMatch(/not found/i);
    expect(votePoll(ROOM, bob, { pollId: poll.id, optionId: 'x' }).error).toMatch(/option/i);

    closePoll(ROOM, alice, poll.id, false);
    expect(votePoll(ROOM, bob, { pollId: poll.id, optionId: poll.options[0].id }).error).toMatch(/closed/i);
  });

  it('only the creator or a meeting admin can close a poll', () => {
    const poll = make();
    expect(closePoll(ROOM, bob, poll.id, false).error).toMatch(/creator|admin/i);
    expect(closePoll(ROOM, bob, poll.id, true).poll.closed).toBe(true);
  });

  it('lists polls oldest first and caps the room total', () => {
    const first = make({ question: 'First' });
    make({ question: 'Second' });
    expect(listPolls(ROOM).map((p) => p.question)).toEqual(['First', 'Second']);
    expect(listPolls(ROOM)[0].id).toBe(first.id);

    for (let i = 2; i < 50; i += 1) make({ question: `Q${i}` });
    expect(createPoll(ROOM, alice, { question: 'Overflow', options: ['A', 'B'] }).error).toMatch(/limit/i);
  });
});
