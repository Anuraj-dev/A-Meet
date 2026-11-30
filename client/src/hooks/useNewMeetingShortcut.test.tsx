import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useNewMeetingShortcut } from './useNewMeetingShortcut';

const at = (url: string) => ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>;

describe('useNewMeetingShortcut', () => {
  it('starts a meeting once when opened from the app shortcut while signed in', () => {
    const start = vi.fn();
    const { rerender } = renderHook(({ signedIn }) => useNewMeetingShortcut(signedIn, start), { wrapper: at('/?new=1'), initialProps: { signedIn: true } });
    rerender({ signedIn: true });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('waits for sign-in', () => {
    const start = vi.fn();
    const { rerender } = renderHook(({ signedIn }) => useNewMeetingShortcut(signedIn, start), { wrapper: at('/?new=1'), initialProps: { signedIn: false } });
    expect(start).not.toHaveBeenCalled();
    rerender({ signedIn: true });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('ignores a normal visit', () => {
    const start = vi.fn();
    renderHook(() => useNewMeetingShortcut(true, start), { wrapper: at('/') });
    expect(start).not.toHaveBeenCalled();
  });
});
