import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeferredAction } from './useDeferredAction';

describe('useDeferredAction', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('runs the action after the delay', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useDeferredAction());
    act(() => result.current.schedule(action, 1500));
    act(() => { vi.advanceTimersByTime(1499); });
    expect(action).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('never runs a pending action after the component unmounts', () => {
    const action = vi.fn();
    const { result, unmount } = renderHook(() => useDeferredAction());
    act(() => result.current.schedule(action, 1500));
    unmount();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(action).not.toHaveBeenCalled();
  });

  it('can cancel a pending action', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useDeferredAction());
    act(() => result.current.schedule(action, 1500));
    act(() => result.current.cancel());
    act(() => { vi.advanceTimersByTime(5000); });
    expect(action).not.toHaveBeenCalled();
  });

  it('replaces an earlier pending action', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result } = renderHook(() => useDeferredAction());
    act(() => { result.current.schedule(first, 1500); result.current.schedule(second, 1500); });
    act(() => { vi.advanceTimersByTime(1500); });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
