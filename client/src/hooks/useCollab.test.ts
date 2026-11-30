/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCollab } from './useCollab';

function makeSocket() {
  const handlers: Record<string, Array<(p: any) => void>> = {};
  const acks: Record<string, any> = {};
  return {
    on: vi.fn((e: string, fn: any) => { (handlers[e] ||= []).push(fn); }),
    off: vi.fn((e: string, fn: any) => { handlers[e] = (handlers[e] || []).filter((h) => h !== fn); }),
    emit: vi.fn((e: string, _payload: any, cb?: (r: any) => void) => { cb?.(acks[e] ?? { ok: true }); }),
    timeout: vi.fn(function timeout(this: any) { return { emit: (e: string, p: any, cb: any) => this.emit(e, p, (r: any) => cb(null, r)) }; }),
    acks,
    fire(e: string, p: any) { (handlers[e] || []).forEach((fn) => fn(p)); },
    count(e: string) { return (handlers[e] || []).length; },
  };
}

const poll = (id: string, extra = {}) => ({
  id, question: `Q ${id}`, options: [], createdBy: { id: 'a', name: 'A' }, createdAt: 1,
  anonymous: false, closed: false, totalVotes: 0, myVote: null, ...extra,
});
const question = (id: string, extra = {}) => ({
  id, text: `T ${id}`, author: null, anonymous: false, createdAt: 1, upvotes: 0,
  upvotedByMe: false, answered: false, pinned: false, mine: false, ...extra,
});

describe('useCollab', () => {
  it('loads snapshots and upserts updates in place', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useCollab(socket as any));

    act(() => socket.fire('poll-snapshot', [poll('p1')]));
    act(() => socket.fire('poll-update', poll('p1', { totalVotes: 3 })));
    act(() => socket.fire('poll-update', poll('p2')));

    expect(result.current.polls.map((p) => [p.id, p.totalVotes])).toEqual([['p1', 3], ['p2', 0]]);
  });

  it('counts unseen activity until marked seen', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useCollab(socket as any));

    act(() => socket.fire('poll-update', poll('p1')));
    act(() => socket.fire('qa-update', question('q1')));
    expect(result.current.unseen).toBe(2);

    act(() => result.current.markSeen());
    expect(result.current.unseen).toBe(0);

    // An update to an already-known item is not "new".
    act(() => socket.fire('poll-update', poll('p1', { totalVotes: 1 })));
    expect(result.current.unseen).toBe(0);
  });

  it('sorts questions: pinned, then open by upvotes, then answered', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useCollab(socket as any));

    act(() => socket.fire('qa-snapshot', [
      question('answered', { answered: true, upvotes: 9 }),
      question('low', { upvotes: 1, createdAt: 1 }),
      question('high', { upvotes: 5 }),
      question('pinned', { pinned: true }),
    ]));

    expect(result.current.questions.map((q) => q.id)).toEqual(['pinned', 'high', 'low', 'answered']);
  });

  it('removes deleted questions', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useCollab(socket as any));
    act(() => socket.fire('qa-snapshot', [question('q1'), question('q2')]));
    act(() => socket.fire('qa-removed', { id: 'q1' }));
    expect(result.current.questions.map((q) => q.id)).toEqual(['q2']);
  });

  it('actions resolve with an error string from the ack', async () => {
    const socket = makeSocket();
    socket.acks['poll-create'] = { error: 'Enter a question' };
    const { result } = renderHook(() => useCollab(socket as any));

    let error: string | null = null;
    await act(async () => { error = await result.current.createPoll({ question: '', options: [] }); });

    expect(error).toBe('Enter a question');
    expect(socket.emit).toHaveBeenCalledWith('poll-create', { question: '', options: [] }, expect.any(Function));
  });

  it('actions resolve null on success', async () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useCollab(socket as any));
    let error: string | null = 'x';
    await act(async () => { error = await result.current.vote('p1', 'o1'); });
    expect(error).toBeNull();
  });

  it('detaches its listeners on unmount', () => {
    const socket = makeSocket();
    const { unmount } = renderHook(() => useCollab(socket as any));
    unmount();
    expect(socket.count('poll-update')).toBe(0);
    expect(socket.count('qa-update')).toBe(0);
  });

  it('keeps counting new questions correctly across deletes and snapshots', () => {
    const socket = makeSocket();
    const { result } = renderHook(() => useCollab(socket as any));

    act(() => socket.fire('qa-snapshot', [question('q1')]));
    act(() => socket.fire('qa-update', question('q2')));
    act(() => socket.fire('qa-removed', { id: 'q2' }));
    act(() => socket.fire('qa-update', question('q1', { upvotes: 1 })));
    expect(result.current.unseen).toBe(1);
    expect(result.current.questions.map((q) => q.id)).toEqual(['q1']);

    // A poll and a question never share bookkeeping.
    act(() => socket.fire('qa-snapshot', []));
    act(() => socket.fire('poll-update', poll('q1')));
    expect(result.current.unseen).toBe(2);
  });
});
