import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KnockDto } from '@a-meet/contracts';
import KnockRequests, { type KnockAnswer } from './KnockRequests';

const gus: KnockDto = { socketId: 's1', requestId: 'r1', user: { id: 'u1', name: 'Gus' }, since: 1 };
const ivy: KnockDto = { socketId: 's2', requestId: 'r2', user: { id: 'u2', name: 'Ivy' }, since: 2 };
const knocks = [gus, ivy];
const OK: KnockAnswer = { ok: true };
const FAILED: KnockAnswer = { ok: false };

/** onRespond whose confirmations the test settles one at a time. */
function controlledRespond() {
  const settles: Array<(answer: KnockAnswer) => void> = [];
  const onRespond = vi.fn<(knock: KnockDto, admit: boolean) => Promise<KnockAnswer>>(() => new Promise((resolve) => { settles.push(resolve); }));
  /** [requestId, admit] for every call so far. */
  const calls = () => onRespond.mock.calls.map(([k, admit]) => [k.requestId, admit]);
  return { onRespond, settles, calls };
}

afterEach(() => { vi.useRealTimers(); });

describe('KnockRequests', () => {
  it('lists who is waiting and admits or denies each', () => {
    const onRespond = vi.fn(async () => OK);
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    expect(screen.getByText(/2 people want to join/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Admit Gus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deny Ivy' }));
    expect(onRespond).toHaveBeenCalledWith(gus, true);
    expect(onRespond).toHaveBeenCalledWith(ivy, false);
  });

  it('admits everyone at once, one confirmed request after another', async () => {
    const { onRespond, settles, calls } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    expect(calls()).toEqual([['r1', true]]);
    await act(async () => { settles[0](OK); });
    expect(calls()).toEqual([['r1', true], ['r2', true]]);
    await act(async () => { settles[1](OK); });
    expect(screen.queryByRole('region', { name: /join requests/i })).not.toBeInTheDocument();
  });

  it('keeps each guest listed until their admission is confirmed', async () => {
    const { onRespond, settles } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    expect(screen.getByText('Gus')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Admit Gus' })).toBeDisabled();
    expect(screen.getByText('Ivy')).toBeInTheDocument();

    await act(async () => { settles[0](OK); });
    expect(screen.queryByText('Gus')).not.toBeInTheDocument();
    expect(screen.getByText('Ivy')).toBeInTheDocument();
  });

  it('restores a guest whose admission failed so the host can retry', async () => {
    const { onRespond, settles } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    await act(async () => { settles[0](FAILED); });
    await act(async () => { settles[1](FAILED); });

    expect(screen.getByRole('button', { name: 'Admit Gus' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Admit Ivy' })).toBeEnabled();
  });

  it('shows a fresh request from the same connection after the earlier one was answered', async () => {
    const onRespond = vi.fn(async () => OK);
    const { rerender } = render(<KnockRequests knocks={[gus]} onRespond={onRespond} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deny Gus' })); });
    expect(screen.queryByText('Gus')).not.toBeInTheDocument();

    // Gus asks again from the same socket: a new request id.
    rerender(<KnockRequests knocks={[{ ...gus, requestId: 'r1b', since: 5 }]} onRespond={onRespond} />);

    expect(screen.getByRole('button', { name: 'Admit Gus' })).toBeEnabled();
  });

  it('Admit all waits out a rate limit and retries the same guest before moving on', async () => {
    vi.useFakeTimers();
    const { onRespond, settles, calls } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    await act(async () => { settles[0]({ ok: false, retryAfterMs: 500 }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(499); });
    expect(calls()).toEqual([['r1', true]]);

    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(calls()).toEqual([['r1', true], ['r1', true]]);
    expect(screen.getByRole('button', { name: 'Admit Gus' })).toBeDisabled();

    await act(async () => { settles[1](OK); });
    expect(calls()).toEqual([['r1', true], ['r1', true], ['r2', true]]);
    await act(async () => { settles[2](OK); });
    expect(screen.queryByRole('region', { name: /join requests/i })).not.toBeInTheDocument();
  });

  it('stops retrying a rate-limited guest who is no longer waiting', async () => {
    vi.useFakeTimers();
    const { onRespond, settles, calls } = controlledRespond();
    const { rerender } = render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    await act(async () => { settles[0]({ ok: false, retryAfterMs: 500 }); });
    rerender(<KnockRequests knocks={[ivy]} onRespond={onRespond} />); // Gus gave up
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });

    expect(calls()).toEqual([['r1', true], ['r2', true]]);
  });

  it('renders nothing when nobody is waiting', () => {
    const { container } = render(<KnockRequests knocks={[]} onRespond={vi.fn(async () => OK)} />);
    expect(container).toBeEmptyDOMElement();
  });
});
