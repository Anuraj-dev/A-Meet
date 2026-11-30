import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  describe('a slow upload', () => {
    // A FileReader whose load the test triggers by hand.
    const readers: Array<{ result: string | null; onload: (() => void) | null; finish: () => void }> = [];
    let OriginalReader: typeof FileReader;
    beforeEach(() => {
      readers.length = 0;
      OriginalReader = globalThis.FileReader;
      globalThis.FileReader = class {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() { readers.push(this as never); }
        readAsDataURL() {}
        finish() { this.result = 'data:image/png;base64,AAAA'; this.onload?.(); }
      } as unknown as typeof FileReader;
    });
    afterEach(() => { globalThis.FileReader = OriginalReader; });

    const upload = () => fireEvent.change(screen.getByLabelText('Upload a background image file'), {
      target: { files: [new File(['img'], 'bg.png', { type: 'image/png' })] },
    });

    it('does not override a choice made while the image was still loading', () => {
      const onChange = vi.fn();
      render(<BackgroundPicker open value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);
      upload();
      fireEvent.click(screen.getByRole('button', { name: 'Blur' }));
      readers[0].finish();
      expect(onChange.mock.calls).toEqual([[{ kind: 'blur', strength: 'strong' }]]);
    });

    it('does not apply an image that finishes loading after the picker closes', () => {
      const onChange = vi.fn();
      const { rerender } = render(<BackgroundPicker open value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);
      upload();
      rerender(<BackgroundPicker open={false} value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);
      readers[0].finish();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('applies only the most recent of two uploads', () => {
      const onChange = vi.fn();
      render(<BackgroundPicker open value={{ kind: 'none' }} onChange={onChange} onClose={vi.fn()} />);
      upload();
      upload();
      readers[1].finish();
      readers[0].finish();
      expect(onChange).toHaveBeenCalledTimes(1);
    });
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
