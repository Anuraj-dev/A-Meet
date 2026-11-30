import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFirstRunTip } from './useFirstRunTip';

beforeEach(() => { try { localStorage.clear(); } catch { /* jsdom */ } });

describe('useFirstRunTip', () => {
  it('shows the tip once per browser', () => {
    const show = vi.fn();
    renderHook(() => useFirstRunTip(true, show));
    expect(show).toHaveBeenCalledTimes(1);
    renderHook(() => useFirstRunTip(true, show));
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('waits until the user is actually in the call', () => {
    const show = vi.fn();
    const { rerender } = renderHook(({ ready }) => useFirstRunTip(ready, show), { initialProps: { ready: false } });
    expect(show).not.toHaveBeenCalled();
    rerender({ ready: true });
    expect(show).toHaveBeenCalledTimes(1);
  });
});
