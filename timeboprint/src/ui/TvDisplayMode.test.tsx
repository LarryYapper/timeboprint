import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import type { DayDoc } from '../../shared/types.ts';
import { usePlanner } from '../store/usePlanner';
import { TvDisplayMode } from './TvDisplayMode';

function seedPlanner(blocks: DayDoc['blocks']) {
  usePlanner.setState({
    doc: {
      date: '2026-12-30',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'Stay focused.',
      blocks,
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'cs' },
    birthdays: ['Eva'],
    upcomingBirthdays: { today: ['Eva'], nextWeek: [], thisMonth: [] },
    onAirByDate: {},
  });
}

describe('TvDisplayMode', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders active block with calm minutes, centered progress meta, DALŠÍ card without time, and closes on Esc', () => {
    vi.setSystemTime(new Date(2026, 11, 30, 9, 20, 0));
    seedPlanner([
      { id: 'b1', label: 'Deep Work', startMin: 540, endMin: 600, color: '#e05a47', source: 'todoist' },
      { id: 'b2', label: 'Oběd', startMin: 600, endMin: 660, color: '#eca621', source: 'skeleton' },
      { id: 'b3', label: 'Review', startMin: 720, endMin: 780, color: '#1e8485', source: 'manual' },
    ]);

    const onClose = vi.fn();
    render(<TvDisplayMode onClose={onClose} />);

    expect(screen.getByText('Deep Work')).toBeInTheDocument();
    expect(screen.getByText('40 min')).toBeInTheDocument();
    expect(screen.getByText('33% · 60 min')).toBeInTheDocument();
    expect(screen.getByText('DALŠÍ')).toBeInTheDocument();
    expect(screen.getByText('Oběd')).toBeInTheDocument();
    expect(screen.getByText('Review')).toBeInTheDocument();

    // Toggle Minimal hides the bottom dock
    fireEvent.click(screen.getByRole('button', { name: 'Standard' }));
    expect(screen.queryByText('DALŠÍ')).not.toBeInTheDocument();

    // Esc closes display mode
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders Free Time countdown to next block and toggles seconds mode', () => {
    vi.setSystemTime(new Date(2026, 11, 30, 10, 15, 30));
    seedPlanner([
      { id: 'b2', label: 'Oběd', startMin: 660, endMin: 720, color: '#eca621', source: 'skeleton' },
    ]);

    render(<TvDisplayMode onClose={vi.fn()} />);

    expect(screen.getByText('VOLNÝ ČAS')).toBeInTheDocument();
    expect(screen.getByText('45 min')).toBeInTheDocument();

    // Cycle seconds: final_minute -> off -> always
    const secBtn = screen.getByRole('button', { name: /Sekundy:/ });
    fireEvent.click(secBtn);
    fireEvent.click(secBtn);
    expect(screen.getByText('44:30')).toBeInTheDocument();
  });
});
