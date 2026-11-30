/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useWhiteboard } from './useWhiteboard';

function makeSocket() {
  const handlers: Record<string, Array<(p: any) => void>> = {};
  return {
    on: vi.fn((e: string, fn: any) => { (handlers[e] ||= []).push(fn); }),
    off: vi.fn((e: string, fn: any) => { handlers[e] = (handlers[e] || []).filter((h) => h !== fn); }),
    emit: vi.fn((_e: string, _p: any, cb?: (r: any) => void) => { cb?.({ ok: true }); }),
    fire(e: string, p: any) { (handlers[e] || []).forEach((fn) => fn(p)); },
  };
}
const s = (id: string, points = [0.1, 0.1]) => ({ id, authorId: 'peer', color: '#000000', width: 2, tool: 'pen', points });

describe('useWhiteboard', () => {
  it('loads the snapshot and tracks board state', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useWhiteboard(socket as any, 'me'));
    act(() => socket.fire('wb-snapshot', { state: { active: true, openedBy: { id: 'a', name: 'A' } }, strokes: [s('1')] }));
    expect(result.current.state.active).toBe(true);
    expect(result.current.strokes.current.map((x) => x.id)).toEqual(['1']);
  });

  it('extends existing strokes with incoming chunks and bumps the version', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useWhiteboard(socket as any, 'me'));
    act(() => socket.fire('wb-draw', s('1', [0.1, 0.1])));
    const v = result.current.version;
    act(() => socket.fire('wb-draw', s('1', [0.2, 0.2])));
    expect(result.current.strokes.current[0].points).toEqual([0.1, 0.1, 0.2, 0.2]);
    expect(result.current.version).toBeGreaterThan(v);
  });

  it('removes and clears strokes', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useWhiteboard(socket as any, 'me'));
    act(() => { socket.fire('wb-draw', s('1')); socket.fire('wb-draw', s('2')); });
    act(() => socket.fire('wb-remove', { ids: ['1'] }));
    expect(result.current.strokes.current.map((x) => x.id)).toEqual(['2']);
    act(() => socket.fire('wb-clear', { by: 'Bob' }));
    expect(result.current.strokes.current).toEqual([]);
  });

  it('drawing locally appends immediately and emits the chunk', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useWhiteboard(socket as any, 'me'));
    const chunk = { id: 'mine', color: '#ff0000', width: 3, tool: 'pen' as const, points: [0.5, 0.5] };
    act(() => result.current.draw(chunk));
    expect(result.current.strokes.current[0]).toMatchObject({ id: 'mine', authorId: 'me' });
    expect(socket.emit).toHaveBeenCalledWith('wb-draw', chunk);
  });

  it('local undo removes my last stroke optimistically', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useWhiteboard(socket as any, 'me'));
    act(() => {
      result.current.draw({ id: 'a', color: '#000000', width: 2, tool: 'pen', points: [0, 0] });
      socket.fire('wb-draw', s('peer-1'));
    });
    act(() => { void result.current.undo(); });
    expect(result.current.strokes.current.map((x) => x.id)).toEqual(['peer-1']);
    expect(socket.emit).toHaveBeenCalledWith('wb-undo', {}, expect.any(Function));
  });
});
