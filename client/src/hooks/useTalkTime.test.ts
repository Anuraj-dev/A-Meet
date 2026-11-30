import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDuration, useTalkTime } from './useTalkTime';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());

describe('useTalkTime', () => {
  it('accumulates speaking time per speaker as the active speaker changes', () => {
    const { result, rerender } = renderHook(({ speaker }) => useTalkTime(speaker), { initialProps: { speaker: 'a' as string | null } });

    act(() => { vi.advanceTimersByTime(3000); });
    rerender({ speaker: 'b' });
    act(() => { vi.advanceTimersByTime(1000); });
    rerender({ speaker: 'a' });
    act(() => { vi.advanceTimersByTime(2000); });
    rerender({ speaker: null });

    expect(result.current.a).toBe(5000);
    expect(result.current.b).toBe(1000);
  });

  it('includes the current speaker\'s live stretch while they keep talking', () => {
    const { result } = renderHook(() => useTalkTime('a'));
    act(() => { vi.advanceTimersByTime(4000); });
    expect(result.current.a).toBeGreaterThanOrEqual(3000);
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0:00'], [59_000, '0:59'], [61_000, '1:01'], [3_600_000, '1:00:00'], [3_725_000, '1:02:05'],
  ])('%d ms → %s', (ms, out) => {
    expect(formatDuration(ms)).toBe(out);
  });
});
