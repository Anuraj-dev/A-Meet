import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BreakoutDialog, { type BreakoutDialogProps } from './BreakoutDialog';

const people = [{ id: 'bob', name: 'Bob' }, { id: 'cara', name: 'Cara' }, { id: 'dev', name: 'Dev' }];

function renderDialog(overrides: Partial<BreakoutDialogProps> = {}) {
  const props: BreakoutDialogProps = {
    open: true, onClose: vi.fn(), people, state: null, currentRoomId: 'mai-nmee-tng',
    onOpenRooms: vi.fn(async () => null), onBroadcast: vi.fn(async () => null), onCloseAll: vi.fn(async () => null),
    onJoinRoom: vi.fn(),
    ...overrides,
  };
  render(<BreakoutDialog {...props} />);
  return props;
}

describe('BreakoutDialog — setup', () => {
  it('opens the chosen number of rooms, shuffling by default', async () => {
    const props = renderDialog();
    fireEvent.change(screen.getByLabelText('Number of rooms'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /open rooms/i }));
    await waitFor(() => expect(props.onOpenRooms).toHaveBeenCalledWith(3, {}));
  });

  it('lets the host place someone in a specific room', async () => {
    const props = renderDialog();
    fireEvent.change(screen.getByLabelText('Number of rooms'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Room for Cara'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /open rooms/i }));
    await waitFor(() => expect(props.onOpenRooms).toHaveBeenCalledWith(2, { cara: 1 }));
  });

  it('shows a server error', async () => {
    renderDialog({ onOpenRooms: vi.fn(async () => 'Could not create breakout rooms') });
    fireEvent.click(screen.getByRole('button', { name: /open rooms/i }));
    expect(await screen.findByText('Could not create breakout rooms')).toBeInTheDocument();
  });
});

describe('BreakoutDialog — running', () => {
  const state = {
    active: true, parentRoomId: 'mai-nmee-tng', openedAt: 0,
    rooms: [
      { roomId: 'aaa-aaaa-aaa', name: 'Room 1', members: [{ id: 'bob', name: 'Bob' }] },
      { roomId: 'bbb-bbbb-bbb', name: 'Room 2', members: [] },
    ],
  };

  it('lists rooms with who is in them and lets the host join one', () => {
    const props = renderDialog({ state });
    const room1 = screen.getByRole('listitem', { name: 'Room 1' });
    expect(within(room1).getByText('Bob')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Room 2' })).getByText(/empty/i)).toBeInTheDocument();
    fireEvent.click(within(room1).getByRole('button', { name: 'Join Room 1' }));
    expect(props.onJoinRoom).toHaveBeenCalledWith('aaa-aaaa-aaa');
  });

  it('broadcasts to every room and closes them all', async () => {
    const props = renderDialog({ state });
    fireEvent.change(screen.getByLabelText(/message every room/i), { target: { value: 'Wrap up' } });
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(props.onBroadcast).toHaveBeenCalledWith('Wrap up'));
    fireEvent.click(screen.getByRole('button', { name: /close all rooms/i }));
    await waitFor(() => expect(props.onCloseAll).toHaveBeenCalled());
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it('offers a way back to the main room when the host is inside a breakout', () => {
    const props = renderDialog({ state, currentRoomId: 'aaa-aaaa-aaa' });
    fireEvent.click(screen.getByRole('button', { name: /back to main room/i }));
    expect(props.onJoinRoom).toHaveBeenCalledWith('mai-nmee-tng');
  });
});
