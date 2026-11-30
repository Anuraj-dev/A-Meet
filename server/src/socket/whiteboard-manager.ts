import { WB_LIMITS, type WbState, type WbStroke, type WbTool } from '@a-meet/contracts';
import type { AuthUser } from '../types.js';

// Shared whiteboard: one board per room, strokes in z-order. In-memory, same
// lifetime as polls/Q&A. Points are normalized and validated so a malicious
// client can't bloat memory or paint off-board.

interface Board {
  state: WbState;
  strokes: WbStroke[];
  byId: Map<string, WbStroke>;
  /** Points (x,y pairs) across every stroke — bounded by WB_LIMITS.maxPointsPerBoard. */
  points: number;
}

const TOOLS: ReadonlySet<WbTool> = new Set(['pen', 'highlighter', 'eraser']);
const COLOR = /^#[0-9a-f]{6}$/i;
const boards = new Map<string, Board>();

function board(roomId: string): Board {
  let b = boards.get(roomId);
  if (!b) {
    b = { state: { active: false, openedBy: null }, strokes: [], byId: new Map(), points: 0 };
    boards.set(roomId, b);
  }
  return b;
}

export function openBoard(roomId: string, user: AuthUser): WbState {
  const b = board(roomId);
  // Idempotent while open: the original opener keeps the board's controls
  // (clear / close) until it is closed.
  if (b.state.active) return b.state;
  b.state = { active: true, openedBy: { id: user.id, name: user.name } };
  return b.state;
}

export function closeBoard(roomId: string): WbState {
  const b = board(roomId);
  b.state = { active: false, openedBy: null };
  return b.state;
}

export function getBoard(roomId: string) {
  const b = boards.get(roomId);
  return { state: b?.state ?? { active: false, openedBy: null }, strokes: b ? b.strokes : [] };
}

type AppendResult = { chunk: WbStroke; error?: never } | { error: string; chunk?: never };

export function appendStroke(roomId: string, user: AuthUser, payload: unknown): AppendResult {
  if (!payload || typeof payload !== 'object') return { error: 'Invalid stroke' };
  const { id, color, width, tool, points } = payload as Record<string, unknown>;
  if (typeof id !== 'string' || !id || id.length > 64) return { error: 'Invalid stroke id' };
  if (typeof color !== 'string' || !COLOR.test(color)) return { error: 'Invalid color' };
  if (typeof width !== 'number' || !Number.isFinite(width) || width < WB_LIMITS.minWidth || width > WB_LIMITS.maxWidth) {
    return { error: 'Invalid width' };
  }
  if (typeof tool !== 'string' || !TOOLS.has(tool as WbTool)) return { error: 'Invalid tool' };
  if (!Array.isArray(points) || points.length === 0 || points.length % 2 !== 0
      || points.length > WB_LIMITS.maxPointsPerChunk * 2
      || points.some((p) => typeof p !== 'number' || !Number.isFinite(p))) {
    return { error: 'Invalid points' };
  }
  const clean = (points as number[]).map((p) => Math.round(Math.min(1, Math.max(0, p)) * 10000) / 10000);

  const b = board(roomId);
  const added = clean.length / 2;
  if (b.points + added > WB_LIMITS.maxPointsPerBoard) return { error: 'The board is full — clear it to keep drawing' };
  const existing = b.byId.get(id);
  if (existing) {
    if (existing.authorId !== user.id) return { error: 'Not your stroke' };
    if (existing.points.length + clean.length > WB_LIMITS.maxPointsPerStroke * 2) return { error: 'Stroke too long' };
    existing.points.push(...clean);
  } else {
    if (b.strokes.length >= WB_LIMITS.maxStrokes) return { error: 'The board is full — clear it to keep drawing' };
    const stroke: WbStroke = { id, authorId: user.id, color: color.toLowerCase(), width, tool: tool as WbTool, points: clean };
    b.strokes.push(stroke);
    b.byId.set(id, stroke);
  }
  b.points += added;
  return { chunk: { id, authorId: user.id, color: color.toLowerCase(), width, tool: tool as WbTool, points: clean } };
}

/** Remove the user's most recent stroke; returns the removed ids. */
export function undoLast(roomId: string, user: AuthUser): string[] {
  const b = boards.get(roomId);
  if (!b) return [];
  for (let i = b.strokes.length - 1; i >= 0; i -= 1) {
    if (b.strokes[i].authorId === user.id) {
      const [removed] = b.strokes.splice(i, 1);
      b.byId.delete(removed.id);
      b.points -= removed.points.length / 2;
      return [removed.id];
    }
  }
  return [];
}

export function clearBoard(roomId: string) {
  const b = boards.get(roomId);
  if (!b) return;
  b.strokes = [];
  b.byId.clear();
  b.points = 0;
}

export function resetBoard(roomId: string) {
  boards.delete(roomId);
}
