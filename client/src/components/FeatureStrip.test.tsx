import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FeatureStrip, { FEATURES } from './FeatureStrip';

describe('FeatureStrip', () => {
  it('lists the headline in-call features as an accessible list', () => {
    render(<FeatureStrip />);
    const list = screen.getByRole('list', { name: /what's inside/i });
    expect(list.querySelectorAll('li')).toHaveLength(FEATURES.length);
    for (const f of ['Live polls', 'Whiteboard', 'Breakout rooms', 'AI notes']) {
      expect(screen.getByText(f)).toBeInTheDocument();
    }
  });
});
