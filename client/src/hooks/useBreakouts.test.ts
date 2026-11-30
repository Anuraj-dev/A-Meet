/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useBreakouts } from './useBreakouts';

// `lost` simulates an acknowledgement that never arrives: socket.io's
// timeout() then calls back with an error instead of a response.
function makeSocket(ack: any = { ok: true }, { lost = false } = {}) {
  const handlers: Record<string, Array<(p: any) => void>> = {};
  const socket = {
    on: vi.fn((e: string, fn: any) => { (handlers[e] ||= []).push(fn); }),
    off: vi.fn((e: string, fn: any) => { handlers[e] = (handlers[e] || []).filter((h) => h !== fn); }),
    emit: vi.fn((_e: string, _p: any, cb?: any) => cb?.(ack)),
    timeout: vi.fn(() => ({
      emit: (e: string, p: any, cb: any) => {
        socket.emit(e, p, () => {});
        if (lost) cb(new Error('operation has timed out'));
        else cb(null, ack);
      },
    })),
    fire(e: string, p: any) { (handlers[e] || []).forEach((fn) => fn(p)); },
  };
  return socket;
}

function setup(socket = makeSocket()) {
  const navigate = vi.fn();
  const onMessage = vi.fn();
  const media = { current: { audioOn: true, videoOn: false, videoDeviceId: 'cam', audioDeviceId: 'mic' } };
  const view = renderHook(() => useBreakouts(socket as any, { navigate, onMessage, media }));
  return { ...view, socket, navigate, onMessage };
}

describe('useBreakouts', () => {
  it('moves you to your assigned room, keeping your mic/camera state', () => {
    const { socket, navigate, onMessage } = setup();
    act(() => socket.fire('breakout-assigned', { roomId: 'brk-aaaa-aaa', name: 'Room 2', parentRoomId: 'mai-nmee-tng' }));
    expect(navigate).toHaveBeenCalledWith('/room/brk-aaaa-aaa', {
      state: { fromLobby: true, startAudioOn: true, startVideoOn: false, videoDeviceId: 'cam', audioDeviceId: 'mic' },
    });
    expect(onMessage).toHaveBeenCalledWith(expect.stringMatching(/Room 2/));
  });

  it('brings you back to the main room when breakouts close', () => {
    const { socket, navigate } = setup();
    act(() => socket.fire('breakout-closed', { parentRoomId: 'mai-nmee-tng' }));
    expect(navigate).toHaveBeenCalledWith('/room/mai-nmee-tng', expect.objectContaining({ state: expect.objectContaining({ fromLobby: true }) }));
  });

  it('surfaces host broadcasts', () => {
    const { socket, onMessage } = setup();
    act(() => socket.fire('breakout-message', { from: 'Hana', text: '2 minutes left' }));
    expect(onMessage).toHaveBeenCalledWith('Hana: 2 minutes left');
  });

  it('tracks the admin overview and exposes actions', async () => {
    const { result, socket } = setup();
    act(() => socket.fire('breakout-state', { active: true, parentRoomId: 'p', rooms: [], openedAt: 1 }));
    expect(result.current.state?.active).toBe(true);

    let err: string | null = 'x';
    await act(async () => { err = await result.current.open(3, { u1: 0 }); });
    expect(err).toBeNull();
    expect(socket.emit).toHaveBeenCalledWith('breakout-open', { count: 3, assignments: { u1: 0 } }, expect.any(Function));
    await act(async () => { await result.current.broadcast('hi'); await result.current.close(); });
    expect(socket.emit).toHaveBeenCalledWith('breakout-broadcast', { text: 'hi' }, expect.any(Function));
    expect(socket.emit).toHaveBeenCalledWith('breakout-close', {}, expect.any(Function));
  });

  it('returns server errors from actions', async () => {
    const { result } = setup(makeSocket({ error: 'Only the meeting admin can manage breakout rooms' }));
    let err: string | null = null;
    await act(async () => { err = await result.current.open(2); });
    expect(err).toMatch(/admin/);
  });

  it('returns a retryable error when the server never acknowledges an action', async () => {
    const { result, socket } = setup(makeSocket(undefined, { lost: true }));
    let errs: Array<string | null> = [];
    await act(async () => {
      errs = [await result.current.open(2), await result.current.broadcast('hi'), await result.current.close()];
    });
    expect(socket.timeout).toHaveBeenCalledTimes(3);
    for (const err of errs) expect(err).toMatch(/try again/i);
  });
});
