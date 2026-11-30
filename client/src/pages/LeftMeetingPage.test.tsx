import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const navigateMock = vi.fn();
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigateMock,
}));

import LeftMeetingPage from './LeftMeetingPage';

function renderAt(state: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/left/abc-defg-hij', state }]}>
      <Routes><Route path="/left/:roomId" element={<LeftMeetingPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { navigateMock.mockClear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe('LeftMeetingPage', () => {
  it('after leaving: shows time spent and rejoins straight into the call with your media choices', () => {
    renderAt({ reason: 'left', durationMs: 754_000, audioOn: true, videoOn: false });
    expect(screen.getByRole('heading', { name: 'You left the meeting' })).toBeInTheDocument();
    expect(screen.getByText(/12:34/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rejoin' }));
    expect(navigateMock).toHaveBeenCalledWith('/room/abc-defg-hij', {
      state: { fromLobby: true, startAudioOn: true, startVideoOn: false },
    });
  });

  it('returns home on its own after a countdown', () => {
    renderAt({ reason: 'left' });
    expect(screen.getByText(/60 seconds/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(navigateMock).toHaveBeenCalledWith('/', { replace: true });
  });

  it('when the meeting ended or you were removed there is no Rejoin', () => {
    const { unmount } = renderAt({ reason: 'ended' });
    expect(screen.getByRole('heading', { name: 'The meeting has ended' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rejoin' })).not.toBeInTheDocument();
    unmount();
    renderAt({ reason: 'removed' });
    expect(screen.getByRole('heading', { name: 'You were removed from the meeting' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rejoin' })).not.toBeInTheDocument();
  });

  it('Return home goes home', () => {
    renderAt({ reason: 'left' });
    fireEvent.click(screen.getByRole('button', { name: 'Return to home screen' }));
    expect(navigateMock).toHaveBeenCalledWith('/', { replace: true });
  });
});
