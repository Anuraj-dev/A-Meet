import { randomUUID } from 'node:crypto';
import { POLL_LIMITS, type PollDto } from '@a-meet/contracts';
import type { AuthUser } from '../types.js';

// Polls are server-authoritative and ephemeral: they live as long as the room's
// in-memory state, like the shared transcript. Each user holds at most one vote
// per poll (changeable until the poll closes).

interface PollOption { id: string; text: string }
export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  createdBy: { id: string; name: string };
  createdAt: number;
  anonymous: boolean;
  closed: boolean;
  /** userId → { optionId, name } */
  votes: Map<string, { optionId: string; name: string }>;
}

type Result = { poll: Poll; error?: never } | { error: string; poll?: never };

const rooms = new Map<string, Poll[]>();

function validate(payload: unknown): { question: string; options: string[]; anonymous: boolean } | string {
  if (!payload || typeof payload !== 'object') return 'Invalid poll';
  const { question, options, anonymous } = payload as Record<string, unknown>;
  if (typeof question !== 'string' || !question.trim()) return 'Enter a question';
  if (question.trim().length > POLL_LIMITS.questionMax) return `Questions can be at most ${POLL_LIMITS.questionMax} characters`;
  if (!Array.isArray(options) || options.some((o) => typeof o !== 'string')) return 'Poll options must be text';
  const trimmed = (options as string[]).map((o) => o.trim());
  if (trimmed.length < POLL_LIMITS.minOptions) return `Add at least ${POLL_LIMITS.minOptions} options`;
  if (trimmed.length > POLL_LIMITS.maxOptions) return `Polls can have at most ${POLL_LIMITS.maxOptions} options`;
  if (trimmed.some((o) => !o)) return 'Options cannot be empty';
  if (trimmed.some((o) => o.length > POLL_LIMITS.optionMax)) return `Options can be at most ${POLL_LIMITS.optionMax} characters`;
  if (new Set(trimmed.map((o) => o.toLowerCase())).size !== trimmed.length) return 'Options must not be duplicates';
  return { question: question.trim(), options: trimmed, anonymous: anonymous === true };
}

export function createPoll(roomId: string, user: AuthUser, payload: unknown, now = Date.now()): Result {
  const parsed = validate(payload);
  if (typeof parsed === 'string') return { error: parsed };
  const list = rooms.get(roomId) ?? [];
  if (list.length >= POLL_LIMITS.maxPollsPerRoom) return { error: 'This meeting reached its poll limit' };
  const poll: Poll = {
    id: randomUUID(),
    question: parsed.question,
    options: parsed.options.map((text) => ({ id: randomUUID(), text })),
    createdBy: { id: user.id, name: user.name },
    createdAt: now,
    anonymous: parsed.anonymous,
    closed: false,
    votes: new Map(),
  };
  list.push(poll);
  rooms.set(roomId, list);
  return { poll };
}

function find(roomId: string, pollId: unknown) {
  if (typeof pollId !== 'string') return undefined;
  return rooms.get(roomId)?.find((p) => p.id === pollId);
}

export function votePoll(roomId: string, user: AuthUser, payload: unknown): Result {
  const { pollId, optionId } = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const poll = find(roomId, pollId);
  if (!poll) return { error: 'Poll not found' };
  if (poll.closed) return { error: 'This poll is closed' };
  if (!poll.options.some((o) => o.id === optionId)) return { error: 'Unknown option' };
  poll.votes.set(user.id, { optionId: optionId as string, name: user.name });
  return { poll };
}

export function closePoll(roomId: string, user: AuthUser, pollId: unknown, isAdmin: boolean): Result {
  const poll = find(roomId, pollId);
  if (!poll) return { error: 'Poll not found' };
  if (poll.createdBy.id !== user.id && !isAdmin) return { error: 'Only the poll creator or the meeting admin can end this poll' };
  poll.closed = true;
  return { poll };
}

export function getPoll(roomId: string, pollId: unknown) {
  return find(roomId, pollId);
}

export function listPolls(roomId: string): Poll[] {
  return [...(rooms.get(roomId) ?? [])];
}

export function clearPolls(roomId: string) {
  rooms.delete(roomId);
}

/** Recipient-tailored view: vote counts for all, `myVote` for this user. */
export function pollForUser(poll: Poll, userId: string): PollDto {
  const counts = new Map<string, Array<{ id: string; name: string }>>();
  for (const [voterId, { optionId, name }] of poll.votes) {
    const list = counts.get(optionId) ?? [];
    list.push({ id: voterId, name });
    counts.set(optionId, list);
  }
  return {
    id: poll.id,
    question: poll.question,
    createdBy: poll.createdBy,
    createdAt: poll.createdAt,
    anonymous: poll.anonymous,
    closed: poll.closed,
    totalVotes: poll.votes.size,
    myVote: poll.votes.get(userId)?.optionId ?? null,
    options: poll.options.map((o) => {
      const voters = counts.get(o.id) ?? [];
      return poll.anonymous
        ? { id: o.id, text: o.text, votes: voters.length }
        : { id: o.id, text: o.text, votes: voters.length, voters };
    }),
  };
}
