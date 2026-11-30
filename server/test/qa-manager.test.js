import { afterEach, describe, expect, it } from 'vitest';
import {
  askQuestion, clearQuestions, deleteQuestion, listQuestions, questionForUser,
  setAnswered, setPinned, toggleUpvote,
} from '../src/socket/qa-manager.js';

const ROOM = 'qa-room';
const alice = { id: 'u-alice', name: 'Alice', avatar: 'a.png' };
const bob = { id: 'u-bob', name: 'Bob', avatar: '' };

afterEach(() => clearQuestions(ROOM));

function ask(user = alice, payload = {}) {
  const r = askQuestion(ROOM, user, { text: 'When do we ship?', ...payload }, 500);
  if (r.error) throw new Error(r.error);
  return r.question;
}

describe('Q&A manager', () => {
  it('records a question with its author', () => {
    const q = ask();
    expect(questionForUser(q, bob.id)).toMatchObject({
      text: 'When do we ship?', author: { id: 'u-alice', name: 'Alice', avatar: 'a.png' },
      anonymous: false, upvotes: 0, upvotedByMe: false, answered: false, pinned: false, mine: false, createdAt: 500,
    });
    expect(questionForUser(q, alice.id).mine).toBe(true);
  });

  it('hides the author of anonymous questions from everyone (but still knows "mine")', () => {
    const q = ask(alice, { anonymous: true });
    expect(questionForUser(q, bob.id).author).toBeNull();
    expect(questionForUser(q, alice.id)).toMatchObject({ author: null, mine: true });
  });

  it.each([[{ text: '  ' }, /enter/i], [{ text: 'x'.repeat(501) }, /500/], [{ text: 42 }, /enter/i]])(
    'rejects invalid questions %#', (payload, message) => {
      expect(askQuestion(ROOM, alice, payload).error).toMatch(message);
    },
  );

  it('upvotes toggle per user', () => {
    const q = ask();
    toggleUpvote(ROOM, bob, q.id);
    toggleUpvote(ROOM, alice, q.id);
    expect(questionForUser(q, bob.id)).toMatchObject({ upvotes: 2, upvotedByMe: true });
    toggleUpvote(ROOM, bob, q.id);
    expect(questionForUser(q, bob.id)).toMatchObject({ upvotes: 1, upvotedByMe: false });
  });

  it('only admins mark answered or pin; pinning one unpins the others', () => {
    const first = ask();
    const second = ask(bob);
    expect(setAnswered(ROOM, first.id, true, false).error).toMatch(/admin/i);
    expect(setAnswered(ROOM, first.id, true, true).question.answered).toBe(true);

    setPinned(ROOM, first.id, true, true);
    const r = setPinned(ROOM, second.id, true, true);
    expect(r.question.pinned).toBe(true);
    expect(r.unpinned?.map((q) => q.id)).toEqual([first.id]);
    expect(first.pinned).toBe(false);
  });

  it('authors or admins can delete', () => {
    const q = ask();
    expect(deleteQuestion(ROOM, bob, q.id, false).error).toMatch(/author|admin/i);
    expect(deleteQuestion(ROOM, alice, q.id, false).ok).toBe(true);
    expect(listQuestions(ROOM)).toHaveLength(0);
  });

  it('reports unknown questions', () => {
    expect(toggleUpvote(ROOM, bob, 'missing').error).toMatch(/not found/i);
  });
});
