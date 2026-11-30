/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useKnock } from './useKnock';

function makeSocket(ack: any = { ok: true, status: 'admitted' }) {
  const handlers: Record<string, Array<(p: any) => void>> = {};
  const socket: any = {
    connected: false,
    connect: vi.fn(() => { socket.connected = true; }),
    disconnect: vi.fn(),
    on: vi.fn((e: string, fn: any) => { (handlers[e] ||= []).push(fn); }),
    off: vi.fn((e: string, fn: any) => { handlers[e] = (handlers[e] || []).filter((h) => h !== fn); }),
    emit: vi.fn(),
    timeout: vi.fn(() => ({ emit: (_e: string, _p: any, cb: any) => cb(ack instanceof Error ? ack : null, ack instanceof Error ? undefined : ack) })),
    fire(e: string, p: any) { (handlers[e] || []).forEach((fn) => fn(p)); },
  };
  return socket;
}

describe('useKnock', () => {
  it('an open meeting admits straight away', async () => {
    const socket = makeSocket();
    const onAdmitted = vi.fn();
    const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
    await act(async () => { await result.current.askToJoin(); });
    expect(socket.connect).toHaveBeenCalled();
    expect(onAdmitted).toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('a locked meeting waits, then admits when the host says yes', async () => {
    const socket = makeSocket({ ok: true, status: 'waiting' });
    const onAdmitted = vi.fn();
    const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
    await act(async () => { await result.current.askToJoin(); });
    expect(result.current.status).toBe('waiting');
    expect(onAdmitted).not.toHaveBeenCalled();

    act(() => socket.fire('knock-result', { admitted: true }));
    expect(onAdmitted).toHaveBeenCalled();
  });

  it('a denied request says so and disconnects', async () => {
    const socket = makeSocket({ ok: true, status: 'waiting' });
    const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
    await act(async () => { await result.current.askToJoin(); });
    act(() => socket.fire('knock-result', { admitted: false }));
    expect(result.current.status).toBe('denied');
    expect(socket.disconnect).toHaveBeenCalled();
  });

  it('cancelling withdraws the request', async () => {
    const socket = makeSocket({ ok: true, status: 'waiting' });
    const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
    await act(async () => { await result.current.askToJoin(); });
    act(() => result.current.cancel());
    expect(socket.emit).toHaveBeenCalledWith('knock-cancel');
    expect(result.current.status).toBe('idle');
  });

  it('falls back to joining when the check itself fails (server still enforces)', async () => {
    const socket = makeSocket(new Error('timeout'));
    const onAdmitted = vi.fn();
    const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
    await act(async () => { await result.current.askToJoin(); });
    expect(onAdmitted).toHaveBeenCalled();
  });

  it('surfaces a server error such as an unknown meeting', async () => {
    const socket = makeSocket({ error: 'Meeting not found' });
    const onAdmitted = vi.fn();
    const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
    await act(async () => { await result.current.askToJoin(); });
    expect(result.current.error).toBe('Meeting not found');
    expect(onAdmitted).not.toHaveBeenCalled();
  });
});
