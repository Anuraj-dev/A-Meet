import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnectionQuality } from './useConnectionQuality';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const pairWithRtt = (seconds: number) => [new Map([['p', { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: seconds }]])];

describe('useConnectionQuality', () => {
  it('polls stats and classifies the connection', async () => {
    const getStats = vi.fn(async () => pairWithRtt(0.05));
    const { result } = renderHook(() => useConnectionQuality(getStats));
    expect(result.current.quality).toBe('unknown');
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(result.current.quality).toBe('good');
    expect(result.current.sample.rttMs).toBe(50);
  });

  it('fires onPoor once after two consecutive poor polls, not on a single blip', async () => {
    let rtt = 0.9;
    const getStats = vi.fn(async () => pairWithRtt(rtt));
    const onPoor = vi.fn();
    renderHook(() => useConnectionQuality(getStats, { onPoor }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(onPoor).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(onPoor).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(onPoor).toHaveBeenCalledTimes(1); // not repeated while it stays poor
    rtt = 0.05;
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    rtt = 0.9;
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(onPoor).toHaveBeenCalledTimes(2); // recovered, then degraded again
  });

  it('survives a stats failure and recovers on the next successful poll', async () => {
    const getStats = vi.fn()
      .mockRejectedValueOnce(new Error('closed'))
      .mockResolvedValue(pairWithRtt(0.05));
    const { result } = renderHook(() => useConnectionQuality(getStats));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(getStats).toHaveBeenCalledTimes(1);
    expect(result.current.quality).toBe('unknown');

    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(getStats).toHaveBeenCalledTimes(2);
    expect(result.current.quality).toBe('good');
  });
});
