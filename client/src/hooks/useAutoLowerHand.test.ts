import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoLowerHand } from './useAutoLowerHand';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useAutoLowerHand', () => {
  it('lowers a raised hand after you speak for a few seconds', () => {
    const lower = vi.fn();
    renderHook(() => useAutoLowerHand({ handRaised: true, speaking: true, lower }));
    act(() => { vi.advanceTimersByTime(2999); });
    expect(lower).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(lower).toHaveBeenCalledTimes(1);
  });

  it('counts speech across natural pauses', () => {
    const lower = vi.fn();
    const { rerender } = renderHook((p) => useAutoLowerHand(p), { initialProps: { handRaised: true, speaking: true, lower } });
    act(() => { vi.advanceTimersByTime(1600); });
    rerender({ handRaised: true, speaking: false, lower });
    act(() => { vi.advanceTimersByTime(900); });
    rerender({ handRaised: true, speaking: true, lower });
    act(() => { vi.advanceTimersByTime(1600); });
    expect(lower).toHaveBeenCalledTimes(1);
  });

  it('starts counting afresh each time the hand goes up', () => {
    const lower = vi.fn();
    const { rerender } = renderHook((p) => useAutoLowerHand(p), { initialProps: { handRaised: true, speaking: true, lower } });
    act(() => { vi.advanceTimersByTime(2000); });
    rerender({ handRaised: false, speaking: true, lower });
    rerender({ handRaised: true, speaking: true, lower });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(lower).not.toHaveBeenCalled();
  });

  it('a short blip of speech does not lower it', () => {
    const lower = vi.fn();
    const { rerender } = renderHook((p) => useAutoLowerHand(p), { initialProps: { handRaised: true, speaking: true, lower } });
    act(() => { vi.advanceTimersByTime(1500); });
    rerender({ handRaised: true, speaking: false, lower });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(lower).not.toHaveBeenCalled();
  });

  it('does nothing when the hand is down', () => {
    const lower = vi.fn();
    renderHook(() => useAutoLowerHand({ handRaised: false, speaking: true, lower }));
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(lower).not.toHaveBeenCalled();
  });
});
