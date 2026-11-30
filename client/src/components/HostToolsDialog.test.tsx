import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import HostToolsDialog, { type HostToolsDialogProps } from './HostToolsDialog';

function setup(overrides: Partial<HostToolsDialogProps> = {}) {
  const props: HostToolsDialogProps = {
    open: true, onClose: vi.fn(),
    policy: { allowChat: true, allowScreenShare: false, allowReactions: true },
    onPolicyChange: vi.fn(),
    locked: false, onToggleLock: vi.fn(),
    breakoutsOpen: 0, onOpenBreakouts: vi.fn(),
    onDownloadAttendance: vi.fn(), onMuteAll: vi.fn(),
    ...overrides,
  };
  render(<HostToolsDialog {...props} />);
  return props;
}

describe('HostToolsDialog', () => {
  it('permission switches reflect and change the room policy', () => {
    const props = setup();
    expect(screen.getByRole('switch', { name: /send chat messages/i })).toBeChecked();
    expect(screen.getByRole('switch', { name: /share their screen/i })).not.toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: /send chat messages/i }));
    expect(props.onPolicyChange).toHaveBeenCalledWith({ allowChat: false });
  });

  it('locks the meeting from a switch', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('switch', { name: /lock meeting/i }));
    expect(props.onToggleLock).toHaveBeenCalled();
  });

  it('opens breakout rooms (closing this dialog), downloads attendance, mutes everyone', () => {
    const props = setup({ breakoutsOpen: 3 });
    expect(screen.getByRole('button', { name: /breakout rooms/i })).toHaveTextContent('3 open');
    fireEvent.click(screen.getByRole('button', { name: /breakout rooms/i }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onOpenBreakouts).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /download attendance/i }));
    expect(props.onDownloadAttendance).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /mute everyone/i }));
    expect(props.onMuteAll).toHaveBeenCalled();
  });
});
