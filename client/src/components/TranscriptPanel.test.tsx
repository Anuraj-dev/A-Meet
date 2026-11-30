import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import theme from '../theme/theme';
import TranscriptPanel from './TranscriptPanel';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const finalizedEntries = [{
  id: 'final-1',
  speaker: { name: 'Alice' },
  ts: new Date('2026-07-30T10:15:00Z'),
  text: 'The finalized speech turn.',
}, {
  id: 'final-2',
  speaker: { name: 'Bob' },
  ts: new Date('2026-07-30T10:16:00Z'),
  text: 'The next finalized speech turn.',
}];

function renderPanel() {
  return render(
    <ThemeProvider theme={theme}>
      <TranscriptPanel
        open
        active
        entries={finalizedEntries}
        isHost={false}
        canContribute
        onEnableContribution={vi.fn()}
        onStop={vi.fn()}
        onDownload={vi.fn()}
        onClose={vi.fn()}
      />
    </ThemeProvider>,
  );
}

describe('TranscriptPanel', () => {
  it('shows finalized speech turns only', () => {
    renderPanel();

    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('The finalized speech turn.')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('The next finalized speech turn.')).toBeInTheDocument();
    expect(screen.queryByText(/^listening$/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('TranscriptPanel — AI notes', () => {
  const summary = {
    summary: 'The team agreed to ship Friday.',
    keyPoints: ['QA is green'],
    decisions: ['Ship on Friday'],
    actionItems: [{ owner: 'Bob', task: 'Write release notes' }, { owner: null, task: 'Book a retro' }],
    generatedAt: 0, entryCount: 2, generatedBy: 'Alice',
  };
  const base = {
    open: true, active: true, entries: finalizedEntries, isHost: false, canContribute: true,
    onEnableContribution: vi.fn(), onStop: vi.fn(), onDownload: vi.fn(), onClose: vi.fn(),
  };
  const renderWith = (extra: Record<string, unknown>) => render(
    <ThemeProvider theme={theme}><TranscriptPanel {...base} {...extra} /></ThemeProvider>,
  );

  it('shows generated notes with decisions and owned action items', () => {
    renderWith({ summary });
    const notes = within(screen.getByRole('region', { name: 'AI notes' }));
    expect(notes.getByText('The team agreed to ship Friday.')).toBeInTheDocument();
    expect(notes.getByText('Ship on Friday')).toBeInTheDocument();
    expect(notes.getByText('Bob')).toBeInTheDocument();
    expect(notes.getByText(/Write release notes/)).toBeInTheDocument();
    expect(notes.getByText(/Book a retro/)).toBeInTheDocument();
  });

  it('the host can generate notes', () => {
    const onSummarize = vi.fn();
    renderWith({ isHost: true, onSummarize });
    fireEvent.click(screen.getByRole('button', { name: /generate ai notes/i }));
    expect(onSummarize).toHaveBeenCalled();
  });

  it('offers an update once the transcript has grown past the notes', () => {
    renderWith({ isHost: true, onSummarize: vi.fn(), summary: { ...summary, entryCount: 1 } });
    expect(screen.getByRole('button', { name: /update ai notes/i })).toBeInTheDocument();
  });

  it('guests cannot trigger generation', () => {
    renderWith({ onSummarize: vi.fn() });
    expect(screen.queryByRole('button', { name: /ai notes/i })).not.toBeInTheDocument();
  });

  it('shows progress and errors', () => {
    renderWith({ isHost: true, onSummarize: vi.fn(), summarizing: true, summaryError: 'Nope' });
    expect(screen.getByRole('button', { name: /generating/i })).toBeDisabled();
    expect(screen.getByText('Nope')).toBeInTheDocument();
  });
});
