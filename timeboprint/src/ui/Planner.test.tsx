import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [
        { id: 's1', label: 'Spánek', startMin: 360, endMin: 420, color: '#f5c443', source: 'skeleton' },
        { id: 'c1', label: 'Team Sync', startMin: 540, endMin: 600, color: '#2563eb', source: 'calendar', sourceId: 'c1', calendarName: 'Work' },
      ],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
    birthdays: ['Alice'],
    upcomingBirthdays: {
      today: ['Alice'],
      nextWeek: [{ name: 'Bob', date: '2026-06-06' }],
      thisMonth: [{ name: 'Carol', date: '2026-06-22' }],
    },
    allDayEvents: [{ id: 'ad1', summary: 'Offsite', calendarId: 'w', calendarName: 'Work', color: '#2563eb' }],
    todoistTasks: [],
    todoistProjects: [],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Planner', () => {
  it('renders date hero + inline all-day chip without Timeboxing title, cleans/groups birthdays, and leaves empty masthead clean', () => {
    usePlanner.setState({
      upcomingBirthdays: {
        today: ['Narozeniny Alice ()'],
        nextWeek: [
          { name: 'Narozeniny Bob (24)', date: '2026-06-06' },
          { name: 'Narozeniny Eve ()', date: '2026-06-06' },
        ],
        thisMonth: [{ name: 'Narozeniny Carol (30)', date: '2026-06-22' }],
      },
    });
    const { container } = render(<Planner />);
    expect(screen.queryByText('Timeboxing')).toBeNull();
    expect(screen.getByText('3. 6. 2026')).toBeInTheDocument();
    expect(screen.getByText('Wed')).toBeInTheDocument();
    expect(screen.getByText('06')).toBeInTheDocument();
    expect(screen.getByText('23')).toBeInTheDocument();
    expect(screen.getByText('Spánek')).toBeInTheDocument();
    expect(screen.getByText('Team Sync')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('This week')).toBeInTheDocument();
    expect(screen.getByText('Sa 6.6. Bob (24), Eve')).toBeInTheDocument();
    expect(screen.getByText('This month')).toBeInTheDocument();
    expect(screen.getByText('Mo 22.6. Carol (30)')).toBeInTheDocument();
    // All-day chip lives inline inside .page__header next to date hero
    expect(container.querySelector('.page__header .page__allday')).not.toBeNull();
    expect(screen.getByText('Offsite')).toBeInTheDocument();
    // Masthead right corner is omitted cleanly when no posters/covers are scheduled
    expect(container.querySelector('.page__tv-corner')).toBeNull();
  });

  it('renders the red vertical current-time slider on today at the current hour and minute fraction', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 3, 9, 30, 0));

    const { container } = render(<Planner />);
    const slider = container.querySelector('.now-slider') as HTMLElement;
    expect(slider).not.toBeNull();
    expect(slider.getAttribute('aria-label')).toBe('Current time 09:30');
    expect(slider.style.left).toBe('50%');
    expect(slider.style.top).toContain('3');
    const nowHourCell = container.querySelector('.grid__hour--now');
    expect(nowHourCell?.textContent).toBe('09');
  });

  it('hides the current-time slider when viewing another date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 4, 9, 30, 0));

    const { container } = render(<Planner />);
    expect(container.querySelector('.now-slider')).toBeNull();
  });

  it('uses Tomorrow (Zítra) instead of This week when the sole this-week birthday is tomorrow', () => {
    usePlanner.setState({
      settings: DEFAULT_SETTINGS,
      birthdays: [],
      upcomingBirthdays: {
        today: [],
        nextWeek: [{ name: 'Kamila', date: '2026-06-04' }],
        thisMonth: [],
      },
    });
    render(<Planner />);
    expect(screen.getByText('Zítra')).toBeInTheDocument();
    expect(screen.queryByText('Tento týden')).toBeNull();
    expect(screen.getByText('Čt 4.6. Kamila')).toBeInTheDocument();
  });
});
