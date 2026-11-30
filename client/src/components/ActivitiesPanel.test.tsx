import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PollDto, QuestionDto } from '@a-meet/contracts';
import theme from '../theme/theme';
import ActivitiesPanel, { type ActivitiesPanelProps } from './ActivitiesPanel';

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });

const poll = (extra: Partial<PollDto> = {}): PollDto => ({
  id: 'p1', question: 'Lunch?', createdBy: { id: 'u-bob', name: 'Bob' }, createdAt: 1,
  anonymous: false, closed: false, totalVotes: 0, myVote: null,
  options: [{ id: 'o1', text: 'Pizza', votes: 0, voters: [] }, { id: 'o2', text: 'Sushi', votes: 0, voters: [] }],
  ...extra,
});
const question = (extra: Partial<QuestionDto> = {}): QuestionDto => ({
  id: 'q1', text: 'When is launch?', author: { id: 'u-bob', name: 'Bob' }, anonymous: false, createdAt: 1,
  upvotes: 2, upvotedByMe: false, answered: false, pinned: false, mine: false, ...extra,
});

function renderPanel(overrides: Partial<ActivitiesPanelProps> = {}) {
  const props: ActivitiesPanelProps = {
    polls: [], questions: [], isHost: false, currentUserId: 'u-me',
    createPoll: vi.fn(async () => null), vote: vi.fn(async () => null), closePoll: vi.fn(async () => null),
    ask: vi.fn(async () => null), upvote: vi.fn(async () => null), markAnswered: vi.fn(async () => null),
    pin: vi.fn(async () => null), deleteQuestion: vi.fn(async () => null),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<ThemeProvider theme={theme}><ActivitiesPanel {...props} /></ThemeProvider>);
  return props;
}

describe('ActivitiesPanel — polls', () => {
  it('creates a poll from the form, dropping blank extra options', async () => {
    const props = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /start a poll/i }));
    fireEvent.change(screen.getByLabelText(/question/i), { target: { value: 'Where to?' } });
    fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Park' } });
    fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'Beach' } });
    fireEvent.click(screen.getByRole('button', { name: /add option/i }));
    fireEvent.click(screen.getByRole('button', { name: /launch/i }));

    await waitFor(() => expect(props.createPoll).toHaveBeenCalledWith({
      question: 'Where to?', options: ['Park', 'Beach'], anonymous: false,
    }));
  });

  it('shows a server error from creation', async () => {
    renderPanel({ createPoll: vi.fn(async () => 'Options must not be duplicates') });
    fireEvent.click(screen.getByRole('button', { name: /start a poll/i }));
    fireEvent.change(screen.getByLabelText(/question/i), { target: { value: 'Q' } });
    fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: /launch/i }));

    expect(await screen.findByText('Options must not be duplicates')).toBeInTheDocument();
  });

  it('votes by clicking an option', () => {
    const props = renderPanel({ polls: [poll()] });
    fireEvent.click(screen.getByRole('button', { name: /vote for sushi/i }));
    expect(props.vote).toHaveBeenCalledWith('p1', 'o2');
  });

  it('shows percentages once you have voted', () => {
    renderPanel({
      polls: [poll({
        myVote: 'o1', totalVotes: 4,
        options: [{ id: 'o1', text: 'Pizza', votes: 3, voters: [] }, { id: 'o2', text: 'Sushi', votes: 1, voters: [] }],
      })],
    });
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByText(/4 votes/i)).toBeInTheDocument();
  });

  it('only the creator or host sees "End poll"', () => {
    renderPanel({ polls: [poll()] });
    expect(screen.queryByRole('button', { name: /end poll/i })).not.toBeInTheDocument();
  });

  it('host can end a poll', () => {
    const props = renderPanel({ polls: [poll()], isHost: true });
    fireEvent.click(screen.getByRole('button', { name: /end poll/i }));
    expect(props.closePoll).toHaveBeenCalledWith('p1');
  });

  it('a closed poll cannot be voted on', () => {
    renderPanel({ polls: [poll({ closed: true })] });
    expect(screen.queryByRole('button', { name: /vote for/i })).not.toBeInTheDocument();
    expect(screen.getByText(/ended/i)).toBeInTheDocument();
  });
});

describe('ActivitiesPanel — Q&A', () => {
  const openQa = () => fireEvent.click(screen.getByRole('tab', { name: /q&a/i }));

  it('asks a question', async () => {
    const props = renderPanel();
    openQa();
    fireEvent.change(screen.getByLabelText(/ask a question/i), { target: { value: 'Is this recorded?' } });
    fireEvent.click(screen.getByRole('button', { name: /^post$/i }));
    await waitFor(() => expect(props.ask).toHaveBeenCalledWith('Is this recorded?', false));
  });

  it('sends a question only once while the first post is pending', async () => {
    let settle!: (err: string | null) => void;
    const ask = vi.fn(() => new Promise<string | null>((resolve) => { settle = resolve; }));
    renderPanel({ ask });
    openQa();
    const box = screen.getByLabelText(/ask a question/i);
    fireEvent.change(box, { target: { value: 'Is this recorded?' } });

    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /^post$/i }));

    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => { settle(null); });
    expect(box).toHaveValue('');
  });

  it('keeps a new draft typed while the previous question was being posted', async () => {
    let settle!: (err: string | null) => void;
    const ask = vi.fn(() => new Promise<string | null>((resolve) => { settle = resolve; }));
    renderPanel({ ask });
    openQa();
    const box = screen.getByLabelText(/ask a question/i);
    fireEvent.change(box, { target: { value: 'First question' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    fireEvent.change(box, { target: { value: 'Second question' } });
    await act(async () => { settle(null); });

    expect(box).toHaveValue('Second question');
    expect(ask).toHaveBeenCalledWith('First question', false);
  });

  it('upvotes a question', () => {
    const props = renderPanel({ questions: [question()] });
    openQa();
    fireEvent.click(screen.getByRole('button', { name: /upvote/i }));
    expect(props.upvote).toHaveBeenCalledWith('q1');
  });

  it('shows "Anonymous" for anonymous questions', () => {
    renderPanel({ questions: [question({ author: null, anonymous: true })] });
    openQa();
    expect(screen.getByText('Anonymous')).toBeInTheDocument();
  });

  it('host gets pin / answered controls; others do not', () => {
    renderPanel({ questions: [question()] });
    openQa();
    expect(screen.queryByRole('button', { name: /mark answered/i })).not.toBeInTheDocument();
  });

  it('host marks a question answered', () => {
    const props = renderPanel({ questions: [question()], isHost: true });
    openQa();
    const item = screen.getByText('When is launch?').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: /mark answered/i }));
    expect(props.markAnswered).toHaveBeenCalledWith('q1', true);
  });

  it('authors can delete their own question', () => {
    const props = renderPanel({ questions: [question({ mine: true })] });
    openQa();
    fireEvent.click(screen.getByRole('button', { name: /delete question/i }));
    expect(props.deleteQuestion).toHaveBeenCalledWith('q1');
  });
});
