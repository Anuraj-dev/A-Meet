// In-call collaboration features (polls, Q&A) — server-authoritative, in-memory
// per room. Wire contracts live here so client and server can't drift.

import type { SocketAck } from './sfu';

export const POLL_LIMITS = {
  questionMax: 300,
  optionMax: 120,
  minOptions: 2,
  maxOptions: 10,
  maxPollsPerRoom: 50,
} as const;

export interface PollOptionDto {
  id: string;
  text: string;
  votes: number;
  /** Voter names — only present on non-anonymous polls. */
  voters?: Array<{ id: string; name: string }>;
}

export interface PollDto {
  id: string;
  question: string;
  options: PollOptionDto[];
  createdBy: { id: string; name: string };
  createdAt: number;
  anonymous: boolean;
  closed: boolean;
  totalVotes: number;
  /** Option the receiving user voted for (tailored per recipient). */
  myVote: string | null;
}

export interface PollCreatePayload {
  question: string;
  options: string[];
  anonymous?: boolean;
}

export type PollAck = SocketAck<{ ok: true; poll: PollDto }>;

export const QA_LIMITS = { questionMax: 500, maxQuestionsPerRoom: 300 } as const;

export interface QuestionDto {
  id: string;
  text: string;
  author: { id: string; name: string; avatar?: string } | null;
  anonymous: boolean;
  createdAt: number;
  upvotes: number;
  upvotedByMe: boolean;
  answered: boolean;
  /** Pinned by the host to highlight what is being answered now. */
  pinned: boolean;
  mine: boolean;
}

export type QuestionAck = SocketAck<{ ok: true; question: QuestionDto }>;

export interface CollabServerToClientEvents {
  'poll-snapshot': (polls: PollDto[]) => void;
  'poll-update': (poll: PollDto) => void;
  'qa-snapshot': (questions: QuestionDto[]) => void;
  'qa-update': (question: QuestionDto) => void;
  'qa-removed': (payload: { id: string }) => void;
}

export interface CollabClientToServerEvents {
  'poll-create': (payload: PollCreatePayload, callback: (response: PollAck) => void) => void;
  'poll-vote': (payload: { pollId: string; optionId: string }, callback: (response: PollAck) => void) => void;
  'poll-close': (payload: { pollId: string }, callback: (response: PollAck) => void) => void;
  'qa-ask': (payload: { text: string; anonymous?: boolean }, callback: (response: QuestionAck) => void) => void;
  'qa-upvote': (payload: { id: string }, callback: (response: QuestionAck) => void) => void;
  'qa-answer': (payload: { id: string; answered: boolean }, callback: (response: QuestionAck) => void) => void;
  'qa-pin': (payload: { id: string; pinned: boolean }, callback: (response: QuestionAck) => void) => void;
  'qa-delete': (payload: { id: string }, callback: (response: SocketAck<{ ok: true }>) => void) => void;
}
