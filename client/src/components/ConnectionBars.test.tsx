import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ConnectionBars from './ConnectionBars';

describe('ConnectionBars', () => {
  it.each([['good', 'Connection: good'], ['fair', 'Connection: fair'], ['poor', 'Connection: poor — video may freeze']] as const)(
    '%s quality is announced', (quality, label) => {
      render(<ConnectionBars quality={quality} sample={{ rttMs: 80, lossPct: 1 }} />);
      expect(screen.getByRole('img', { name: label })).toBeInTheDocument();
    },
  );

  it('renders nothing before there is a measurement', () => {
    const { container } = render(<ConnectionBars quality="unknown" sample={{ rttMs: null, lossPct: null }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
