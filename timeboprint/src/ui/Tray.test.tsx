import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Tray } from './Tray';
import { usePlanner } from '../store/usePlanner';
import type { Block, DayDoc } from '../core/model';

const trayBlock = (id: string, label: string): Block => ({
  id, label, startMin: 360, endMin: 390, colStart: 0, colSpan: 2, color: '#ccc', source: 'todoist', sourceId: id,
});

beforeEach(() => {
  localStorage.clear();
  const doc: DayDoc = {
    date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
    blocks: [], unscheduled: [trayBlock('a', 'Buy milk')],
  };
  usePlanner.setState({ doc });
});

describe('Tray', () => {
  it('lists unscheduled task labels', () => {
    render(<Tray />);
    expect(screen.getByText('Buy milk')).toBeInTheDocument();
  });

  it('hides a task from the sheet via its hide control', () => {
    render(<Tray />);
    fireEvent.click(screen.getByRole('button', { name: /hide buy milk/i }));
    expect(usePlanner.getState().doc!.unscheduled).toHaveLength(0);
  });

  it('completes a task, removing it from the tray', () => {
    render(<Tray />);
    fireEvent.click(screen.getByRole('button', { name: /complete buy milk/i }));
    expect(usePlanner.getState().doc!.unscheduled).toHaveLength(0);
  });

  it('renders nothing when the tray is empty', () => {
    usePlanner.setState({ doc: { ...usePlanner.getState().doc!, unscheduled: [] } });
    const { container } = render(<Tray />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is marked no-print', () => {
    const { container } = render(<Tray />);
    expect(container.querySelector('.no-print')).not.toBeNull();
  });
});
