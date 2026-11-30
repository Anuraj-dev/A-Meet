/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMutedSpeechHint } from './useMutedSpeechHint';

let level = 0;
const closed = vi.fn();
class FakeCtx {
  createMediaStreamSource() { return { connect: vi.fn(), disconnect: vi.fn() }; }
  createAnalyser() {
    return { fftSize: 1024, getFloatTimeDomainData: (arr: Float32Array) => arr.fill(level) };
  }
  state = 'running';
  resume = vi.fn(async () => {});
  close = closed.mockResolvedValue(undefined);
}
const track = () => {
  const clone = { enabled: false, stop: vi.fn() };
  return { clone: vi.fn(() => clone), _clone: clone } as any;
};

beforeEach(() => {
  vi.useFakeTimers();
  level = 0;
  closed.mockClear();
  (globalThis as any).AudioContext = FakeCtx;
  (globalThis as any).MediaStream = class { constructor(public t: any[]) {} };
});
afterEach(() => vi.useRealTimers());

describe('useMutedSpeechHint', () => {
  it('hints when you talk while muted, using a local clone that is enabled', () => {
    const onHint = vi.fn();
    const t = track();
    renderHook(() => useMutedSpeechHint({ track: t, muted: true, onHint }));
    expect(t._clone.enabled).toBe(true);
    level = 0.2; // ~-14 dB
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onHint).toHaveBeenCalledTimes(1);
  });

  it('stays quiet in silence', () => {
    const onHint = vi.fn();
    renderHook(() => useMutedSpeechHint({ track: track(), muted: true, onHint }));
    level = 0.0005;
    act(() => { vi.advanceTimersByTime(5000); });
    expect(onHint).not.toHaveBeenCalled();
  });

  it('does nothing while unmuted and releases everything when you unmute', () => {
    const onHint = vi.fn();
    const t = track();
    const { rerender } = renderHook((p) => useMutedSpeechHint(p), { initialProps: { track: t, muted: true, onHint } });
    rerender({ track: t, muted: false, onHint });
    expect(t._clone.stop).toHaveBeenCalled();
    expect(closed).toHaveBeenCalled();
    level = 0.3;
    act(() => { vi.advanceTimersByTime(3000); });
    expect(onHint).not.toHaveBeenCalled();
  });
});
