import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import HostControlsDialog from './HostControlsDialog';

describe('HostControlsDialog', () => {
  it('reflects the policy and sends a change per switch', () => {
    const onChange = vi.fn();
    render(<HostControlsDialog open onClose={vi.fn()} policy={{ allowChat: true, allowScreenShare: false, allowReactions: true }} onChange={onChange} />);
    expect(screen.getByRole('switch', { name: /send chat messages/i })).toBeChecked();
    expect(screen.getByRole('switch', { name: /share their screen/i })).not.toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: /send chat messages/i }));
    expect(onChange).toHaveBeenCalledWith({ allowChat: false });
    fireEvent.click(screen.getByRole('switch', { name: /send reactions/i }));
    expect(onChange).toHaveBeenCalledWith({ allowReactions: false });
  });
});
