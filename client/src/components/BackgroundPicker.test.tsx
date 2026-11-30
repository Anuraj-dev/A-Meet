import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BackgroundPicker from './BackgroundPicker';
import { parseBackgroundChoice } from '../utils/background-choice';

describe('BackgroundPicker', () => {
  it('offers none, two blur strengths and the presets', () => {
    const onChange = vi.fn();
    render(<BackgroundPicker open value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Slightly blur' }));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'blur', strength: 'light' });
    fireEvent.click(screen.getByRole('button', { name: 'Blur' }));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'blur', strength: 'strong' });
    fireEvent.click(screen.getByRole('button', { name: 'Ocean' }));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'preset', id: 'ocean' });
    fireEvent.click(screen.getByRole('button', { name: 'No effect' }));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'none' });
  });

  it('marks the current choice as pressed', () => {
    render(<BackgroundPicker open value={{ kind: 'preset', id: 'dusk' }} onChange={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Dusk' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'No effect' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('uses an uploaded image', async () => {
    const onChange = vi.fn();
    render(<BackgroundPicker open value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);
    const file = new File(['img'], 'bg.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Upload a background image file'), { target: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ kind: 'custom', dataUrl: expect.stringMatching(/^data:image\/png/) }));
  });

  it('rejects non-images', async () => {
    const onChange = vi.fn();
    render(<BackgroundPicker open value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);
    const file = new File(['x'], 'a.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Upload a background image file'), { target: { files: [file] } });
    expect(await screen.findByText(/choose an image/i)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('parseBackgroundChoice', () => {
  it('reads saved choices and migrates the old blur flag', () => {
    expect(parseBackgroundChoice('{"kind":"preset","id":"ocean"}', null)).toEqual({ kind: 'preset', id: 'ocean' });
    expect(parseBackgroundChoice(null, 'on')).toEqual({ kind: 'blur', strength: 'strong' });
    expect(parseBackgroundChoice('garbage', null)).toEqual({ kind: 'none' });
    expect(parseBackgroundChoice('{"kind":"preset","id":"nope"}', null)).toEqual({ kind: 'none' });
  });
});
