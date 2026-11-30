import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CommandPalette, { type PaletteCommand } from './CommandPalette';

function setup() {
  const run = { mic: vi.fn(), wb: vi.fn(), bg: vi.fn() };
  const commands: PaletteCommand[] = [
    { id: 'mic', label: 'Turn on microphone', keywords: ['unmute'], shortcut: 'Ctrl+D', run: run.mic },
    { id: 'wb', label: 'Start a whiteboard', keywords: ['draw'], run: run.wb },
    { id: 'bg', label: 'Backgrounds and effects', keywords: ['blur'], run: run.bg },
  ];
  const onClose = vi.fn();
  render(<CommandPalette open commands={commands} onClose={onClose} />);
  return { run, onClose };
}

describe('CommandPalette', () => {
  it('filters as you type and runs the top match on Enter', () => {
    const { run, onClose } = setup();
    const input = screen.getByRole('combobox', { name: /search actions/i });
    fireEvent.change(input, { target: { value: 'blur' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(run.bg).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('moves the selection with the arrow keys', () => {
    const { run } = setup();
    const input = screen.getByRole('combobox', { name: /search actions/i });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowUp' }); // wraps to the end
    expect(screen.getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(run.bg).toHaveBeenCalled();
  });

  it('scrolls the option chosen with the arrow keys into view', () => {
    const scrolled: Array<string | null> = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this.textContent); });
    try {
      setup();
      const input = screen.getByRole('combobox', { name: /search actions/i });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(scrolled.at(-1)).toBe('Start a whiteboard');
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(scrolled.at(-1)).toBe('Backgrounds and effects');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('runs a clicked command and shows its shortcut', () => {
    const { run } = setup();
    expect(screen.getByText('Ctrl+D')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /start a whiteboard/i }));
    expect(run.wb).toHaveBeenCalled();
  });

  it('says when nothing matches', () => {
    setup();
    fireEvent.change(screen.getByRole('combobox', { name: /search actions/i }), { target: { value: 'zzz' } });
    expect(screen.getByText(/no matching actions/i)).toBeInTheDocument();
  });
});
