import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import KnockRequests from './KnockRequests';

const knocks = [
  { socketId: 's1', user: { id: 'u1', name: 'Gus' }, since: 1 },
  { socketId: 's2', user: { id: 'u2', name: 'Ivy' }, since: 2 },
];

describe('KnockRequests', () => {
  it('lists who is waiting and admits or denies each', () => {
    const onRespond = vi.fn();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    expect(screen.getByText(/2 people want to join/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Admit Gus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deny Ivy' }));
    expect(onRespond).toHaveBeenCalledWith('s1', true);
    expect(onRespond).toHaveBeenCalledWith('s2', false);
  });

  it('admits everyone at once', () => {
    const onRespond = vi.fn();
    render(<KnockRequests knocks={knocks} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: /admit all/i }));
    expect(onRespond).toHaveBeenCalledTimes(2);
  });

  it('renders nothing when nobody is waiting', () => {
    const { container } = render(<KnockRequests knocks={[]} onRespond={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
