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
    pendingAcks: [] as any[],
    timeout: vi.fn(() => ({
      emit: (_e: string, _p: any, cb: any) => {
        if (ack === 'defer') { socket.pendingAcks.push(cb); return; }
        cb(ack instanceof Error ? ack : null, ack instanceof Error ? undefined : ack);
      },
    })),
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

  describe('a lobby that is left or changes room', () => {
    it('ignores a late acknowledgement after the user cancels', async () => {
      const socket = makeSocket('defer');
      const onAdmitted = vi.fn();
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
      act(() => { void result.current.askToJoin(); });
      expect(result.current.status).toBe('checking');

      act(() => result.current.cancel());
      act(() => socket.pendingAcks[0](null, { ok: true, status: 'admitted' }));

      expect(onAdmitted).not.toHaveBeenCalled();
      expect(result.current.status).toBe('idle');
    });

    it('ignores a late timeout after the user cancels (no fallback entry)', async () => {
      const socket = makeSocket('defer');
      const onAdmitted = vi.fn();
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
      act(() => { void result.current.askToJoin(); });
      act(() => result.current.cancel());
      act(() => socket.pendingAcks[0](new Error('operation has timed out')));
      expect(onAdmitted).not.toHaveBeenCalled();
    });

    it('withdraws the request and ignores its late acknowledgement when the lobby unmounts', async () => {
      const socket = makeSocket('defer');
      const onAdmitted = vi.fn();
      const { result, unmount } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
      act(() => { void result.current.askToJoin(); });

      unmount();
      socket.pendingAcks[0](null, { ok: true, status: 'admitted' });

      expect(socket.emit).toHaveBeenCalledWith('knock-cancel');
      expect(onAdmitted).not.toHaveBeenCalled();
    });

    it('withdraws a waiting request when the lobby unmounts', async () => {
      const socket = makeSocket({ ok: true, status: 'waiting' });
      const { result, unmount } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
      await act(async () => { await result.current.askToJoin(); });
      unmount();
      expect(socket.emit).toHaveBeenCalledWith('knock-cancel');
    });

    it('does not withdraw anything when the lobby unmounts without an active request', () => {
      const socket = makeSocket();
      const { unmount } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
      unmount();
      expect(socket.emit).not.toHaveBeenCalledWith('knock-cancel');
    });

    it('does not let an admission for the previous room navigate after the room changes', async () => {
      const socket = makeSocket({ ok: true, status: 'waiting' });
      const onAdmitted = vi.fn();
      const { result, rerender } = renderHook(({ roomId }) => useKnock(socket, roomId, onAdmitted), {
        initialProps: { roomId: 'abc-defg-hij' },
      });
      await act(async () => { await result.current.askToJoin(); });

      rerender({ roomId: 'zzz-yyyy-xxx' });
      act(() => socket.fire('knock-result', { admitted: true }));

      expect(socket.emit).toHaveBeenCalledWith('knock-cancel');
      expect(onAdmitted).not.toHaveBeenCalled();
      expect(result.current.status).toBe('idle');
    });

    it('ignores an admission that arrives with no request in flight', () => {
      const socket = makeSocket();
      const onAdmitted = vi.fn();
      renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
      act(() => socket.fire('knock-result', { admitted: true }));
      expect(onAdmitted).not.toHaveBeenCalled();
    });

    it('ignores the first attempt\'s acknowledgement once a newer attempt has started', async () => {
      const socket = makeSocket('defer');
      const onAdmitted = vi.fn();
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
      act(() => { void result.current.askToJoin(); });
      act(() => result.current.cancel());
      act(() => { void result.current.askToJoin(); });

      act(() => socket.pendingAcks[0](null, { ok: true, status: 'admitted' }));
      expect(onAdmitted).not.toHaveBeenCalled();

      act(() => socket.pendingAcks[1](null, { ok: true, status: 'waiting' }));
      expect(result.current.status).toBe('waiting');
    });
  });

  describe('connection loss', () => {
    it('returns a waiting guest to a retryable state when the socket drops', async () => {
      const socket = makeSocket({ ok: true, status: 'waiting' });
      const onAdmitted = vi.fn();
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', onAdmitted));
      await act(async () => { await result.current.askToJoin(); });

      act(() => { socket.connected = false; socket.fire('disconnect', 'transport close'); });

      expect(result.current.status).toBe('idle');
      expect(result.current.error).toMatch(/connection/i);
      act(() => socket.fire('knock-result', { admitted: true }));
      expect(onAdmitted).not.toHaveBeenCalled();
    });

    it('lets the guest ask again after the drop', async () => {
      const socket = makeSocket({ ok: true, status: 'waiting' });
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
      await act(async () => { await result.current.askToJoin(); });
      act(() => { socket.connected = false; socket.fire('disconnect', 'transport close'); });

      await act(async () => { await result.current.askToJoin(); });

      expect(result.current.status).toBe('waiting');
      expect(result.current.error).toBe('');
    });

    it('does not report a lost connection when the guest cancels (which disconnects)', async () => {
      const socket = makeSocket({ ok: true, status: 'waiting' });
      socket.disconnect = vi.fn(() => { socket.connected = false; socket.fire('disconnect', 'io client disconnect'); });
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
      await act(async () => { await result.current.askToJoin(); });
      act(() => result.current.cancel());
      expect(result.current.error).toBe('');
      expect(result.current.status).toBe('idle');
    });

    it('keeps the denied state when the denial disconnects the socket', async () => {
      const socket = makeSocket({ ok: true, status: 'waiting' });
      socket.disconnect = vi.fn(() => { socket.connected = false; socket.fire('disconnect', 'io client disconnect'); });
      const { result } = renderHook(() => useKnock(socket, 'abc-defg-hij', vi.fn()));
      await act(async () => { await result.current.askToJoin(); });
      act(() => socket.fire('knock-result', { admitted: false }));
      expect(result.current.status).toBe('denied');
      expect(result.current.error).toBe('');
    });
  });
});
