/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MeetingSummaryDto } from '@a-meet/contracts';
import { useMeetingNotes } from './useMeetingNotes';

function makeSocket() {
  const handlers: Record<string, Array<(p: any) => void>> = {};
  const acks: Array<(err: Error | null, response?: any) => void> = [];
  const socket: any = {
    on: vi.fn((e: string, fn: any) => { (handlers[e] ||= []).push(fn); }),
    off: vi.fn((e: string, fn: any) => { handlers[e] = (handlers[e] || []).filter((h) => h !== fn); }),
    timeout: vi.fn(() => ({ emit: (_e: string, _p: any, cb: any) => { acks.push(cb); } })),
    broadcast(s: MeetingSummaryDto) { (handlers['transcript-summary'] || []).forEach((fn) => fn(s)); },
    reconnect() { (handlers['connect'] || []).forEach((fn) => fn(undefined)); },
    acks,
  };
  return socket;
}

const notes = (transcriptRevision: number, summary = `rev ${transcriptRevision}`): MeetingSummaryDto => ({
  summary, keyPoints: [], decisions: [], actionItems: [], generatedAt: transcriptRevision * 10, entryCount: transcriptRevision, transcriptRevision, generatedBy: 'Host',
});

describe('useMeetingNotes', () => {
  it('shows the notes from a broadcast and from its own request', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useMeetingNotes(socket, 'room'));
    act(() => socket.broadcast(notes(3)));
    expect(result.current.summary?.summary).toBe('rev 3');

    act(() => result.current.requestSummary());
    expect(result.current.summarizing).toBe(true);
    act(() => socket.acks[0](null, { ok: true, summary: notes(5) }));
    expect(result.current.summarizing).toBe(false);
    expect(result.current.summary?.summary).toBe('rev 5');
  });

  it('a slow acknowledgement never replaces newer notes that were already broadcast', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useMeetingNotes(socket, 'room'));
    act(() => result.current.requestSummary());
    act(() => socket.broadcast(notes(9)));

    act(() => socket.acks[0](null, { ok: true, summary: notes(7) }));

    expect(result.current.summary?.summary).toBe('rev 9');
  });

  it('a late broadcast of older notes never replaces newer ones', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useMeetingNotes(socket, 'room'));
    act(() => socket.broadcast(notes(8)));
    act(() => socket.broadcast(notes(4)));
    expect(result.current.summary?.summary).toBe('rev 8');

    act(() => socket.broadcast(notes(8, 'rev 8 again')));
    expect(result.current.summary?.summary).toBe('rev 8 again');
  });

  it('starts fresh in another room, where revisions count from that room', () => {
    const socket = makeSocket();
    const { result, rerender } = renderHook(({ room }) => useMeetingNotes(socket, room), { initialProps: { room: 'main' } });
    act(() => socket.broadcast(notes(20)));

    rerender({ room: 'breakout' });
    expect(result.current.summary).toBeNull();
    act(() => socket.broadcast(notes(2)));
    expect(result.current.summary?.summary).toBe('rev 2');
  });

  it('surfaces a server error', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useMeetingNotes(socket, 'room'));
    act(() => result.current.requestSummary());
    act(() => socket.acks[0](null, { error: 'Nothing to summarize yet' }));
    expect(result.current.summaryError).toBe('Nothing to summarize yet');
    expect(result.current.summarizing).toBe(false);
  });

  it('after a reconnect, notes from the restarted server replace the old ones even with a lower revision', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useMeetingNotes(socket, 'room'));
    act(() => socket.broadcast(notes(40)));
    act(() => socket.reconnect());
    // Still shows the notes it had until new ones arrive.
    expect(result.current.summary?.summary).toBe('rev 40');
    act(() => socket.broadcast(notes(8)));
    expect(result.current.summary?.summary).toBe('rev 8');
    // Ordering applies again within the new server session.
    act(() => socket.broadcast(notes(5)));
    expect(result.current.summary?.summary).toBe('rev 8');
  });
});
