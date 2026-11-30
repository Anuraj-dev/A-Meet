import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import KnockRequests from './KnockRequests';

const knocks = [
  { socketId: 's1', user: { id: 'u1', name: 'Gus' }, since: 1 },
  { socketId: 's2', user: { id: 'u2', name: 'Ivy' }, since: 2 },
];

/** onRespond whose confirmations the test settles one at a time. */
function controlledRespond() {
  const settles: Array<(ok: boolean) => void> = [];
  const onRespond = vi.fn(() => new Promise<boolean>((resolve) => { settles.push(resolve); }));
  return { onRespond, settles };
}

describe('KnockRequests', () => {
  it('lists who is waiting and admits or denies each', () => {
    const onRespond = vi.fn(async () => true);
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    expect(screen.getByText(/2 people want to join/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Admit Gus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deny Ivy' }));
    expect(onRespond).toHaveBeenCalledWith('s1', true);
    expect(onRespond).toHaveBeenCalledWith('s2', false);
  });

  it('admits everyone at once, one confirmed request after another', async () => {
    const { onRespond, settles } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    expect(onRespond.mock.calls).toEqual([['s1', true]]);
    await act(async () => { settles[0](true); });
    expect(onRespond.mock.calls).toEqual([['s1', true], ['s2', true]]);
    await act(async () => { settles[1](true); });
    expect(screen.queryByRole('region', { name: /join requests/i })).not.toBeInTheDocument();
  });

  it('keeps each guest listed until their admission is confirmed', async () => {
    const { onRespond, settles } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    expect(screen.getByText('Gus')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Admit Gus' })).toBeDisabled();
    expect(screen.getByText('Ivy')).toBeInTheDocument();

    await act(async () => { settles[0](true); });
    expect(screen.queryByText('Gus')).not.toBeInTheDocument();
    expect(screen.getByText('Ivy')).toBeInTheDocument();
  });

  it('restores a guest whose admission failed so the host can retry', async () => {
    const { onRespond, settles } = controlledRespond();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));

    await act(async () => { settles[0](false); });
    await act(async () => { settles[1](false); });

    expect(screen.getByRole('button', { name: 'Admit Gus' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Admit Ivy' })).toBeEnabled();
  });

  it('renders nothing when nobody is waiting', () => {
    const { container } = render(<KnockRequests knocks={[]} onRespond={vi.fn(async () => true)} />);
    expect(container).toBeEmptyDOMElement();
  });
});
