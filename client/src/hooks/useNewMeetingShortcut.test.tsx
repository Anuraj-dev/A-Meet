import { act, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router';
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

  it('does not start another meeting when the user goes Back from the room it created', () => {
    const start = vi.fn();
    let nav: NavigateFunction = () => {};
    function Landing() {
      nav = useNavigate();
      useNewMeetingShortcut(true, () => { start(); nav('/room/abc'); });
      return <p>landing {useLocation().search}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/?new=1']}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/room/:id" element={<p>room</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('room')).toBeInTheDocument();

    act(() => { void nav(-1); });

    expect(screen.getByText(/^landing/)).toHaveTextContent('landing');
    expect(screen.getByText(/^landing/).textContent).not.toMatch(/new=1/);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
