import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ShortcutsDialog from './ShortcutsDialog';
import { CALL_SHORTCUTS } from '../hooks/useCallShortcuts';

describe('ShortcutsDialog', () => {
  it('lists every call shortcut', () => {
    render(<ShortcutsDialog open onClose={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: /keyboard shortcuts/i })).toBeInTheDocument();
    for (const s of CALL_SHORTCUTS) {
      expect(screen.getByText(s.label)).toBeInTheDocument();
    }
  });

  it('closes from the Done button', () => {
    const onClose = vi.fn();
    render(<ShortcutsDialog open onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /done/i }));

    expect(onClose).toHaveBeenCalled();
  });
});
