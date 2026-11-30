import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SettingsDialog, { type SettingsDialogProps } from './SettingsDialog';

function setup(overrides: Partial<SettingsDialogProps> = {}) {
  const props: SettingsDialogProps = {
    open: true, onClose: vi.fn(),
    receiveVideo: true, onReceiveVideoChange: vi.fn(),
    showSelf: true, onShowSelfChange: vi.fn(),
    soundEnabled: true, onToggleSound: vi.fn(),
    onShowShortcuts: vi.fn(),
    ...overrides,
  };
  render(<SettingsDialog {...props} />);
  return props;
}

describe('SettingsDialog', () => {
  it('toggles incoming video, self view and sound effects', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('switch', { name: /show incoming video/i }));
    expect(props.onReceiveVideoChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('switch', { name: /show my own tile/i }));
    expect(props.onShowSelfChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('switch', { name: /sound effects/i }));
    expect(props.onToggleSound).toHaveBeenCalled();
  });

  it('reflects current values', () => {
    setup({ receiveVideo: false, showSelf: false, soundEnabled: false });
    expect(screen.getByRole('switch', { name: /show incoming video/i })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /show my own tile/i })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /sound effects/i })).not.toBeChecked();
  });

  it('opens the keyboard shortcuts', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: /keyboard shortcuts/i }));
    expect(props.onShowShortcuts).toHaveBeenCalled();
  });
});
