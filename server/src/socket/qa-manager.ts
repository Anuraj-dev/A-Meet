import { randomUUID } from 'node:crypto';
import { QA_LIMITS, type QuestionDto } from '@a-meet/contracts';
import type { AuthUser } from '../types.js';

// Audience Q&A: anyone asks (optionally anonymously), everyone upvotes, the
// meeting admin marks answered / pins the one being discussed. In-memory.

export interface Question {
  id: string;
  text: string;
  author: { id: string; name: string; avatar?: string };
  anonymous: boolean;
  createdAt: number;
  upvoters: Set<string>;
  answered: boolean;
  pinned: boolean;
}

type Result = { question: Question; error?: never; unpinned?: Question[] } | { error: string; question?: never; unpinned?: never };

const rooms = new Map<string, Question[]>();

function find(roomId: string, id: unknown) {
  if (typeof id !== 'string') return undefined;
  return rooms.get(roomId)?.find((q) => q.id === id);
}

export function askQuestion(roomId: string, user: AuthUser, payload: unknown, now = Date.now()): Result {
  const { text, anonymous } = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  if (typeof text !== 'string' || !text.trim()) return { error: 'Enter a question' };
  if (text.trim().length > QA_LIMITS.questionMax) return { error: `Questions can be at most ${QA_LIMITS.questionMax} characters` };
  const list = rooms.get(roomId) ?? [];
  if (list.length >= QA_LIMITS.maxQuestionsPerRoom) return { error: 'This meeting reached its question limit' };
  const question: Question = {
    id: randomUUID(),
    text: text.trim(),
    author: { id: user.id, name: user.name, avatar: user.avatar },
    anonymous: anonymous === true,
    createdAt: now,
    upvoters: new Set(),
    answered: false,
    pinned: false,
  };
  list.push(question);
  rooms.set(roomId, list);
  return { question };
}

export function toggleUpvote(roomId: string, user: AuthUser, id: unknown): Result {
  const q = find(roomId, id);
  if (!q) return { error: 'Question not found' };
  if (q.upvoters.has(user.id)) q.upvoters.delete(user.id);
  else q.upvoters.add(user.id);
  return { question: q };
}

export function setAnswered(roomId: string, id: unknown, answered: unknown, isAdmin: boolean): Result {
  const q = find(roomId, id);
  if (!q) return { error: 'Question not found' };
  if (!isAdmin) return { error: 'Only the meeting admin can mark questions answered' };
  q.answered = answered === true;
  if (q.answered) q.pinned = false;
  return { question: q };
}

export function setPinned(roomId: string, id: unknown, pinned: unknown, isAdmin: boolean): Result {
  const q = find(roomId, id);
  if (!q) return { error: 'Question not found' };
  if (!isAdmin) return { error: 'Only the meeting admin can pin questions' };
  const unpinned: Question[] = [];
  if (pinned === true) {
    for (const other of rooms.get(roomId) ?? []) {
      if (other !== q && other.pinned) { other.pinned = false; unpinned.push(other); }
    }
  }
  q.pinned = pinned === true;
  return { question: q, unpinned };
}

export function deleteQuestion(roomId: string, user: AuthUser, id: unknown, isAdmin: boolean): { ok: true } | { error: string } {
  const q = find(roomId, id);
  if (!q) return { error: 'Question not found' };
  if (q.author.id !== user.id && !isAdmin) return { error: 'Only the author or the meeting admin can delete this question' };
  rooms.set(roomId, (rooms.get(roomId) ?? []).filter((x) => x !== q));
  return { ok: true };
}

export function listQuestions(roomId: string): Question[] {
  return [...(rooms.get(roomId) ?? [])];
}

export function clearQuestions(roomId: string) {
  rooms.delete(roomId);
}

export function questionForUser(q: Question, userId: string): QuestionDto {
  return {
    id: q.id,
    text: q.text,
    author: q.anonymous ? null : q.author,
    anonymous: q.anonymous,
    createdAt: q.createdAt,
    upvotes: q.upvoters.size,
    upvotedByMe: q.upvoters.has(userId),
    answered: q.answered,
    pinned: q.pinned,
    mine: q.author.id === userId,
  };
}
