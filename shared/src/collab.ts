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

export interface CollabServerToClientEvents extends WbServerToClientEvents, RecordingServerToClientEvents, SummaryServerToClientEvents, AccessServerToClientEvents, BreakoutServerToClientEvents, PolicyServerToClientEvents {
  'poll-snapshot': (polls: PollDto[]) => void;
  'poll-update': (poll: PollDto) => void;
  'qa-snapshot': (questions: QuestionDto[]) => void;
  'qa-update': (question: QuestionDto) => void;
  'qa-removed': (payload: { id: string }) => void;
}

export interface CollabClientToServerEvents extends WbClientToServerEvents, RecordingClientToServerEvents, SummaryClientToServerEvents, AccessClientToServerEvents, BreakoutClientToServerEvents, AttendanceClientToServerEvents, PolicyClientToServerEvents {
  'poll-create': (payload: PollCreatePayload, callback: (response: PollAck) => void) => void;
  'poll-vote': (payload: { pollId: string; optionId: string }, callback: (response: PollAck) => void) => void;
  'poll-close': (payload: { pollId: string }, callback: (response: PollAck) => void) => void;
  'qa-ask': (payload: { text: string; anonymous?: boolean }, callback: (response: QuestionAck) => void) => void;
  'qa-upvote': (payload: { id: string }, callback: (response: QuestionAck) => void) => void;
  'qa-answer': (payload: { id: string; answered: boolean }, callback: (response: QuestionAck) => void) => void;
  'qa-pin': (payload: { id: string; pinned: boolean }, callback: (response: QuestionAck) => void) => void;
  'qa-delete': (payload: { id: string }, callback: (response: SocketAck<{ ok: true }>) => void) => void;
}

// ---- Whiteboard ----------------------------------------------------------
// The board is a fixed 16:9 surface; points are normalized to [0,1] on both
// axes and sent as a flat [x0, y0, x1, y1, ...] array so payloads stay small.

export const WB_LIMITS = {
  maxPointsPerChunk: 256,
  maxPointsPerStroke: 4000,
  maxStrokes: 4000,
  /**
   * Aggregate budget across every stroke on one board. Each join ships the
   * whole board, so this keeps a snapshot to a few MB however it is filled.
   */
  maxPointsPerBoard: 200_000,
  minWidth: 1,
  maxWidth: 48,
} as const;

export type WbTool = 'pen' | 'highlighter' | 'eraser';

export interface WbStrokeChunk {
  /** Client-generated stroke id; later chunks with the same id extend it. */
  id: string;
  color: string;
  width: number;
  tool: WbTool;
  points: number[];
}

export interface WbStroke extends WbStrokeChunk {
  authorId: string;
}

export interface WbState {
  active: boolean;
  openedBy: { id: string; name: string } | null;
}

export interface WbServerToClientEvents {
  'wb-snapshot': (payload: { state: WbState; strokes: WbStroke[] }) => void;
  'wb-state': (state: WbState) => void;
  'wb-draw': (chunk: WbStroke) => void;
  'wb-remove': (payload: { ids: string[] }) => void;
  'wb-clear': (payload: { by: string }) => void;
}

export interface WbClientToServerEvents {
  'wb-open': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true }>) => void) => void;
  'wb-close': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true }>) => void) => void;
  'wb-draw': (chunk: WbStrokeChunk) => void;
  'wb-undo': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true }>) => void) => void;
  'wb-clear': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true }>) => void) => void;
}

// ---- Recording presence ----------------------------------------------------
// Recording happens locally in the recorder's browser; the server only tells
// everyone who is recording so nobody is recorded without knowing.
export interface RecordingStatePayload { recorders: Array<{ id: string; name: string }> }

export interface RecordingServerToClientEvents {
  'recording-update': (payload: RecordingStatePayload) => void;
}
export interface RecordingClientToServerEvents {
  'recording-state': (payload: { recording: boolean }) => void;
}

// ---- AI meeting notes --------------------------------------------------------
export interface MeetingSummaryDto {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: Array<{ owner: string | null; task: string }>;
  generatedAt: number;
  /** Transcript entries covered — lets clients show "N new lines since". */
  entryCount: number;
  /**
   * Transcript revision the notes were made from (always set by the server). Advances on every new line
   * and every correction, so it changes even when the entry count does not.
   */
  transcriptRevision?: number;
  generatedBy: string;
}

export interface SummaryServerToClientEvents {
  'transcript-summary': (summary: MeetingSummaryDto) => void;
}
export interface SummaryClientToServerEvents {
  'transcript-summarize': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true; summary: MeetingSummaryDto }>) => void) => void;
}

// ---- Meeting lock / knock-to-join ----------------------------------------
export interface KnockDto { socketId: string; requestId: string; user: { id: string; name: string; avatar?: string }; since: number }
export type KnockAck = SocketAck<{ ok: true; status: 'admitted' } | { ok: true; status: 'waiting'; requestId: string }>;

export interface AccessServerToClientEvents {
  'room-lock-state': (payload: { locked: boolean }) => void;
  /** Admins only: everyone currently waiting to be let in. */
  'knock-pending': (knocks: KnockDto[]) => void;
  /** To a knocker: the admin's answer. */
  'knock-result': (payload: { admitted: boolean; roomId: string; requestId: string }) => void;
  /**
   * join-room refused: the meeting is locked and you weren't admitted, it
   * doesn't exist, it has ended (or its breakout session closed), or the
   * server couldn't check right now.
   */
  'join-denied': (payload: { reason: 'locked' | 'not-found' | 'ended' | 'unavailable' }) => void;
}
export interface AccessClientToServerEvents {
  'room-lock': (payload: { locked: boolean }, callback: (response: SocketAck<{ ok: true }>) => void) => void;
  'knock': (payload: { roomId: string }, callback: (response: KnockAck) => void) => void;
  'knock-cancel': (payload?: { requestId?: string }) => void;
  'knock-respond': (payload: { socketId: string; requestId: string; admit: boolean }, callback: (response: SocketAck<{ ok: true }>) => void) => void;
}

// ---- Breakout rooms ------------------------------------------------------------
export interface BreakoutStateDto {
  active: boolean;
  parentRoomId: string | null;
  rooms: Array<{ roomId: string; name: string; members: Array<{ id: string; name: string }> }>;
  openedAt: number | null;
}
export interface BreakoutServerToClientEvents {
  /** Admins: the live breakout overview. */
  'breakout-state': (state: BreakoutStateDto) => void;
  /** Participant: go to this breakout room. */
  'breakout-assigned': (payload: { roomId: string; name: string; parentRoomId: string }) => void;
  /** Everyone in a breakout room: breakouts ended, return to the main room. */
  'breakout-closed': (payload: { parentRoomId: string }) => void;
  'breakout-message': (payload: { from: string; text: string }) => void;
}
export interface BreakoutClientToServerEvents {
  'breakout-open': (
    payload: { count: number; assignments?: Record<string, number> },
    callback: (response: SocketAck<{ ok: true; state: BreakoutStateDto }>) => void,
  ) => void;
  'breakout-broadcast': (payload: { text: string }, callback: (response: SocketAck<{ ok: true }>) => void) => void;
  'breakout-close': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true }>) => void) => void;
}
export const BREAKOUT_LIMITS = { maxRooms: 20, messageMax: 500 } as const;

// ---- Attendance -------------------------------------------------------------
export interface AttendanceRowDto {
  id: string; name: string; email: string;
  firstJoinedAt: number; lastLeftAt: number | null; totalMs: number; visits: number; present: boolean;
}
export interface AttendanceClientToServerEvents {
  'attendance-report': (payload: Record<string, never>, callback: (response: SocketAck<{ ok: true; rows: AttendanceRowDto[] }>) => void) => void;
}

// ---- Host controls -------------------------------------------------------------
/** What non-admin participants may do. Admins are never restricted. */
export interface RoomPolicyDto { allowChat: boolean; allowScreenShare: boolean; allowReactions: boolean }
export const DEFAULT_ROOM_POLICY: RoomPolicyDto = { allowChat: true, allowScreenShare: true, allowReactions: true };
export interface PolicyServerToClientEvents { 'room-policy': (policy: RoomPolicyDto) => void }
export interface PolicyClientToServerEvents {
  'room-policy-set': (payload: Partial<RoomPolicyDto>, callback: (response: SocketAck<{ ok: true; policy: RoomPolicyDto }>) => void) => void;
}
