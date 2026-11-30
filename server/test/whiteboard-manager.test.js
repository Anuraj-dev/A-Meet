import { afterEach, describe, expect, it } from 'vitest';
import { WB_LIMITS } from '@a-meet/contracts';
import {
  appendStroke, clearBoard, closeBoard, getBoard, openBoard, resetBoard, undoLast,
} from '../src/socket/whiteboard-manager.js';

const ROOM = 'wb-room';
const alice = { id: 'u-alice', name: 'Alice', avatar: '' };
const bob = { id: 'u-bob', name: 'Bob', avatar: '' };
const chunk = (extra = {}) => ({ id: 's1', color: '#ff0000', width: 4, tool: 'pen', points: [0.1, 0.2, 0.3, 0.4], ...extra });

afterEach(() => resetBoard(ROOM));

describe('whiteboard manager', () => {
  it('opens and closes the board, remembering who opened it', () => {
    expect(openBoard(ROOM, alice)).toEqual({ active: true, openedBy: { id: 'u-alice', name: 'Alice' } });
    expect(closeBoard(ROOM)).toEqual({ active: false, openedBy: null });
  });

  it('appends chunks with the same id to one stroke owned by its author', () => {
    appendStroke(ROOM, alice, chunk());
    const r = appendStroke(ROOM, alice, chunk({ points: [0.5, 0.6] }));
    expect(r.chunk).toMatchObject({ id: 's1', authorId: 'u-alice', points: [0.5, 0.6] });
    expect(getBoard(ROOM).strokes).toEqual([
      { id: 's1', authorId: 'u-alice', color: '#ff0000', width: 4, tool: 'pen', points: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] },
    ]);
  });

  it('will not let another user extend someone else\'s stroke', () => {
    appendStroke(ROOM, alice, chunk());
    expect(appendStroke(ROOM, bob, chunk()).error).toMatch(/stroke/i);
  });

  it('rounds points and clamps them to the board', () => {
    const r = appendStroke(ROOM, alice, chunk({ points: [0.123456, -0.5, 1.7, 0.5] }));
    expect(r.chunk.points).toEqual([0.1235, 0, 1, 0.5]);
  });

  it.each([
    [{ color: 'red' }],
    [{ color: '#12345' }],
    [{ width: 0 }],
    [{ width: 100 }],
    [{ tool: 'laser' }],
    [{ points: [0.1] }],
    [{ points: [0.1, 'x'] }],
    [{ points: [] }],
    [{ points: Array(514).fill(0.5) }],
    [{ id: '' }],
    [{ id: 'x'.repeat(65) }],
  ])('rejects malformed chunk %#', (extra) => {
    expect(appendStroke(ROOM, alice, chunk(extra)).error).toBeTruthy();
  });

  it('caps the number of points per stroke', () => {
    const big = Array(512).fill(0.5);
    for (let i = 0; i < 15; i += 1) appendStroke(ROOM, alice, chunk({ points: big }));
    expect(appendStroke(ROOM, alice, chunk({ points: big })).error).toMatch(/long/i);
  });

  it('reopening an active board keeps the original opener', () => {
    openBoard(ROOM, alice);
    expect(openBoard(ROOM, bob)).toEqual({ active: true, openedBy: { id: 'u-alice', name: 'Alice' } });
    expect(getBoard(ROOM).state.openedBy).toEqual({ id: 'u-alice', name: 'Alice' });
    closeBoard(ROOM);
    expect(openBoard(ROOM, bob).openedBy).toEqual({ id: 'u-bob', name: 'Bob' });
  });

  it('caps the total points on a board so a snapshot stays bounded', () => {
    const full = Array(WB_LIMITS.maxPointsPerChunk * 2).fill(0.5);
    let sent = 0;
    let stroke = 0;
    while (sent + WB_LIMITS.maxPointsPerChunk <= WB_LIMITS.maxPointsPerBoard) {
      const id = `s${stroke}`;
      for (let n = 0; n + WB_LIMITS.maxPointsPerChunk <= WB_LIMITS.maxPointsPerStroke
        && sent + WB_LIMITS.maxPointsPerChunk <= WB_LIMITS.maxPointsPerBoard; n += WB_LIMITS.maxPointsPerChunk) {
        expect(appendStroke(ROOM, alice, chunk({ id, points: full })).error).toBeUndefined();
        sent += WB_LIMITS.maxPointsPerChunk;
      }
      stroke += 1;
    }
    const remaining = WB_LIMITS.maxPointsPerBoard - sent;
    if (remaining > 0) appendStroke(ROOM, alice, chunk({ id: 'tail', points: Array(remaining * 2).fill(0.5) }));
    expect(appendStroke(ROOM, bob, chunk({ id: 'over', points: [0.1, 0.1] })).error).toMatch(/full/i);
    const total = getBoard(ROOM).strokes.reduce((sum, s) => sum + s.points.length / 2, 0);
    expect(total).toBe(WB_LIMITS.maxPointsPerBoard);
    expect(JSON.stringify(getBoard(ROOM)).length).toBeLessThan(8 * 1024 * 1024);

    // Undo and clear give the budget back.
    undoLast(ROOM, alice);
    expect(appendStroke(ROOM, bob, chunk({ id: 'after-undo', points: [0.1, 0.1] })).error).toBeUndefined();
    clearBoard(ROOM);
    expect(appendStroke(ROOM, alice, chunk({ id: 'after-clear', points: full })).error).toBeUndefined();
  });

  it('undo removes the user\'s most recent stroke only', () => {
    appendStroke(ROOM, alice, chunk({ id: 'a1' }));
    appendStroke(ROOM, bob, chunk({ id: 'b1' }));
    appendStroke(ROOM, alice, chunk({ id: 'a2' }));

    expect(undoLast(ROOM, alice)).toEqual(['a2']);
    expect(getBoard(ROOM).strokes.map((s) => s.id)).toEqual(['a1', 'b1']);
    expect(undoLast(ROOM, { id: 'nobody', name: 'N' })).toEqual([]);
  });

  it('clear wipes every stroke', () => {
    appendStroke(ROOM, alice, chunk());
    clearBoard(ROOM);
    expect(getBoard(ROOM).strokes).toEqual([]);
  });
});
