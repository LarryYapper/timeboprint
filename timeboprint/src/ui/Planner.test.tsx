import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('Planner', () => {
  it('renders the title and hour labels', () => {
    render(<Planner />);
    expect(screen.getByText('Timeboxing')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('23')).toBeInTheDocument();
  });

  it('renders a block label from the skeleton', () => {
    render(<Planner />);
    expect(screen.getAllByText('Spánek').length).toBeGreaterThan(0);
  });
});
