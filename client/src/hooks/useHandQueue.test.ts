import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHandQueue } from './useHandQueue';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1000); });
afterEach(() => vi.useRealTimers());

const people = (raised: string[]) => ['a', 'b', 'c'].map((id) => ({ id, handRaised: raised.includes(id) }));

describe('useHandQueue', () => {
  it('numbers raised hands in the order they went up', () => {
    const { result, rerender } = renderHook(({ list }) => useHandQueue(list), { initialProps: { list: people(['b']) } });
    vi.setSystemTime(2000);
    rerender({ list: people(['b', 'a']) });
    expect(result.current).toEqual({ b: 1, a: 2 });
  });

  it('moves everyone up when a hand is lowered, and a re-raise goes to the back', () => {
    const { result, rerender } = renderHook(({ list }) => useHandQueue(list), { initialProps: { list: people(['a']) } });
    vi.setSystemTime(2000); rerender({ list: people(['a', 'b']) });
    vi.setSystemTime(3000); rerender({ list: people(['b']) });
    expect(result.current).toEqual({ b: 1 });
    vi.setSystemTime(4000); rerender({ list: people(['b', 'a']) });
    expect(result.current).toEqual({ b: 1, a: 2 });
  });
});
