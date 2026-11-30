import { useCallback, useEffect, useRef, useState } from 'react';
import type { WbState, WbStroke, WbStrokeChunk } from '@a-meet/contracts';
import type { AppSocket } from '../services/socket';

type AckResult = Promise<string | null>;

/**
 * Shared whiteboard state. Strokes live in a ref (they mutate at pointer rate);
 * `version` bumps on every change so the canvas knows to repaint.
 */
export function useWhiteboard(socket: AppSocket, selfId: string | undefined) {
  const [state, setState] = useState<WbState>({ active: false, openedBy: null });
  const [version, setVersion] = useState(0);
  const [lastClearedBy, setLastClearedBy] = useState<string | null>(null);
  const strokes = useRef<WbStroke[]>([]);
  const byId = useRef(new Map<string, WbStroke>());
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const apply = useCallback((chunk: WbStroke) => {
    const existing = byId.current.get(chunk.id);
    if (existing) existing.points.push(...chunk.points);
    else {
      const stroke = { ...chunk, points: [...chunk.points] };
      strokes.current.push(stroke);
      byId.current.set(chunk.id, stroke);
    }
  }, []);

  const removeIds = useCallback((ids: string[]) => {
    const drop = new Set(ids);
    strokes.current = strokes.current.filter((s) => !drop.has(s.id));
    ids.forEach((id) => byId.current.delete(id));
  }, []);

  useEffect(() => {
    const onSnapshot = ({ state: next, strokes: list }: { state: WbState; strokes: WbStroke[] }) => {
      setState(next);
      strokes.current = list.map((s) => ({ ...s, points: [...s.points] }));
      byId.current = new Map(strokes.current.map((s) => [s.id, s]));
      bump();
    };
    const onState = (next: WbState) => setState(next);
    const onDraw = (chunk: WbStroke) => { apply(chunk); bump(); };
    const onRemove = ({ ids }: { ids: string[] }) => { removeIds(ids); bump(); };
    const onClear = ({ by }: { by: string }) => {
      strokes.current = [];
      byId.current.clear();
      setLastClearedBy(by);
      bump();
    };
    socket.on('wb-snapshot', onSnapshot);
    socket.on('wb-state', onState);
    socket.on('wb-draw', onDraw);
    socket.on('wb-remove', onRemove);
    socket.on('wb-clear', onClear);
    return () => {
      socket.off('wb-snapshot', onSnapshot);
      socket.off('wb-state', onState);
      socket.off('wb-draw', onDraw);
      socket.off('wb-remove', onRemove);
      socket.off('wb-clear', onClear);
    };
  }, [socket, apply, removeIds, bump]);

  const request = useCallback((event: 'wb-open' | 'wb-close' | 'wb-undo' | 'wb-clear'): AckResult => new Promise((resolve) => {
    socket.emit(event, {}, (response) => resolve(response && 'error' in response && response.error ? response.error : null));
  }), [socket]);

  const draw = useCallback((chunk: WbStrokeChunk) => {
    apply({ ...chunk, authorId: selfId ?? 'me' });
    bump();
    socket.emit('wb-draw', chunk);
  }, [socket, selfId, apply, bump]);

  const undo = useCallback(() => {
    const mine = [...strokes.current].reverse().find((s) => s.authorId === (selfId ?? 'me'));
    if (mine) { removeIds([mine.id]); bump(); }
    return request('wb-undo');
  }, [selfId, removeIds, bump, request]);

  return {
    state,
    strokes,
    version,
    lastClearedBy,
    draw,
    undo,
    open: useCallback(() => request('wb-open'), [request]),
    close: useCallback(() => request('wb-close'), [request]),
    clear: useCallback(() => request('wb-clear'), [request]),
  };
}

export type WhiteboardApi = ReturnType<typeof useWhiteboard>;
