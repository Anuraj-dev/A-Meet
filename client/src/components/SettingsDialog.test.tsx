import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SettingsDialog, { type SettingsDialogProps } from './SettingsDialog';

function setup(overrides: Partial<SettingsDialogProps> = {}) {
  const props: SettingsDialogProps = {
    open: true, onClose: vi.fn(),
    receiveVideo: true, onReceiveVideoChange: vi.fn(),
    showSelf: true, onShowSelfChange: vi.fn(),
    soundEnabled: true, onToggleSound: vi.fn(),
    soundVolume: 0.8, onSoundVolumeChange: vi.fn(),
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

  it('sets the sound effects volume with a slider, previewing on release', () => {
    const props = setup({ soundVolume: 0.8 });
    const slider = screen.getByRole('slider', { name: /sound effects volume/i });
    expect(slider).toHaveValue('80');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(props.onSoundVolumeChange).toHaveBeenLastCalledWith(0.75, true);
  });

  it('hides the volume slider while sound effects are off', () => {
    setup({ soundEnabled: false });
    expect(screen.queryByRole('slider', { name: /sound effects volume/i })).toBeNull();
  });

  it('opens the keyboard shortcuts', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: /keyboard shortcuts/i }));
    expect(props.onShowShortcuts).toHaveBeenCalled();
  });
});
