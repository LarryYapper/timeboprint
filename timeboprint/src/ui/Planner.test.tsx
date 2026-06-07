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

describe('Planner tray rendering', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('renders unscheduled tasks from the tray', () => {
    const doc = usePlanner.getState().doc!;
    usePlanner.setState({
      doc: {
        ...doc,
        unscheduled: [{ id: 'u1', label: 'Tray task', startMin: 360, endMin: 390, colStart: 0, colSpan: 2, color: '#ccc', source: 'todoist', sourceId: 'u1' }],
      },
    });
    render(<Planner />);
    expect(screen.getByText('Tray task')).toBeInTheDocument();
  });
});
