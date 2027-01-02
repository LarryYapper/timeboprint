import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toolbar } from './Toolbar';
import { usePlanner, resetStoreTimersForTest, todayISO } from '../store/usePlanner';
import { api } from '../api/client';
import { CATEGORY, DEFAULT_SETTINGS } from '../constants';
import { addDaysISO } from '../../shared/date.ts';
import type { SecretsStatus } from '../../shared/types.ts';

const SECRETS: SecretsStatus = {
  hasTodoistToken: false,
  todoistUserIdDetected: null,
  hasGoogleCredentials: false,
  googleClientId: '',
  googleConnected: false,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
};

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'getDay').mockImplementation(async (date) => ({
    date,
    startHour: 6,
    endHour: 23,
    title: 'Timeboxing',
    quote: 'q',
    blocks: [],
    hiddenTodoistIds: [],
    hiddenCalendarEventIds: [],
  }));
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
    secretsStatus: SECRETS,
    selectedId: null,
    calendarSyncing: false,
    todoistSyncing: false,
    bannerError: null,
    warnings: [],
    taskSyncStatus: {},
    creator: null,
  });
});

describe('Toolbar', () => {
  it('supports Today / Tomorrow quick switch without arrow buttons, date picker, add block, or delete buttons', async () => {
    render(<Toolbar />);
    expect(screen.queryByLabelText('Previous day')).toBeNull();
    expect(screen.queryByLabelText('Next day')).toBeNull();
    expect(screen.queryByLabelText('Sheet date')).toBeNull();
    expect(screen.queryByText('+ Add block')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(usePlanner.getState().doc?.date).not.toBe('2026-06-03');
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(usePlanner.getState().doc?.date).not.toBe('2026-06-03');
  });

  it('opens the block creator via the Q keyboard shortcut and Quick Add toolbar icon button', async () => {
    render(<Toolbar />);
    await userEvent.keyboard('q');
    expect(usePlanner.getState().creator?.startMin).toBe(6 * 60);

    usePlanner.getState().cancelCreator();
    await userEvent.click(screen.getByRole('button', { name: 'Quick Add' }));
    expect(usePlanner.getState().creator?.startMin).toBe(6 * 60);
  });

  it('shows dismissible error banner and icon sync controls when connected', async () => {
    const onOpenSettings = vi.fn();
    usePlanner.setState({
      bannerError: 'Todoist rejected the token.',
      secretsStatus: { ...SECRETS, hasTodoistToken: true, googleConnected: true },
    });
    render(<Toolbar onOpenSettings={onOpenSettings} />);
    expect(screen.getByText('Todoist rejected the token.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh Todoist' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh Google Calendar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(usePlanner.getState().bannerError).toBeNull();
  });

  it('renders Czech UI labels by default when language is cs', () => {
    usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, language: 'cs' } });
    render(<Toolbar />);
    expect(screen.getByRole('button', { name: 'Dnes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zítra' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tisk' })).toBeInTheDocument();
  });

  it('renders Books, TV, and Movie icon openers in the top toolbar when provided', async () => {
    usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, language: 'cs' } });
    const onOpenBooks = vi.fn();
    const onOpenTvShows = vi.fn();
    const onOpenMovies = vi.fn();
    render(
      <Toolbar
        onOpenBooks={onOpenBooks}
        onOpenTvShows={onOpenTvShows}
        onOpenMovies={onOpenMovies}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Knihy' }));
    await userEvent.click(screen.getByRole('button', { name: 'TV' }));
    await userEvent.click(screen.getByRole('button', { name: 'Film' }));
    expect(onOpenBooks).toHaveBeenCalledTimes(1);
    expect(onOpenTvShows).toHaveBeenCalledTimes(1);
    expect(onOpenMovies).toHaveBeenCalledTimes(1);
  });

  it('shows the Woke up now button only on Today, previews halved Ranní rutina & moved Snídaně, and replans on Confirm', async () => {
    const today = todayISO();
    const tomorrow = addDaysISO(today, 1);

    usePlanner.setState({
      settings: { ...DEFAULT_SETTINGS, language: 'en' },
      doc: {
        date: tomorrow,
        startHour: 6,
        endHour: 23,
        title: 'Timeboxing',
        quote: 'q',
        blocks: [],
        hiddenTodoistIds: [],
        hiddenCalendarEventIds: [],
      },
    });
    const { unmount } = render(<Toolbar />);
    expect(screen.queryByRole('button', { name: 'I woke up now' })).toBeNull();
    unmount();

    usePlanner.setState({
      doc: {
        date: today,
        startHour: 6,
        endHour: 23,
        title: 'Timeboxing',
        quote: 'q',
        blocks: [
          { id: 'sleep-am', label: 'Spánek', startMin: 6 * 60, endMin: 7 * 60, color: CATEGORY.sleep, source: 'skeleton' },
          { id: 'morning', label: 'Ranní rutina', startMin: 7 * 60, endMin: 8 * 60 + 30, color: CATEGORY.routineRed, source: 'skeleton' },
          { id: 'breakfast', label: 'Snídaně', startMin: 7 * 60, endMin: 8 * 60, color: CATEGORY.meal, source: 'skeleton' },
          { id: 'task-1', label: 'Morning task', startMin: 9 * 60, endMin: 10 * 60, color: CATEGORY.anki, source: 'manual' },
        ],
        hiddenTodoistIds: [],
        hiddenCalendarEventIds: [],
      },
    });
    render(<Toolbar />);

    const wakeBtn = screen.getByRole('button', { name: 'I woke up now' });
    await userEvent.click(wakeBtn);

    expect(screen.getByRole('dialog', { name: 'Replan day from wake-up' })).toBeInTheDocument();
    const timeInput = screen.getByLabelText('Wake-up time') as HTMLInputElement;
    fireEvent.change(timeInput, { target: { value: '10:15' } });
    expect(timeInput.value).toBe('10:15');
    expect(screen.getByText('½ length')).toBeInTheDocument();
    expect(screen.getByText('Ranní rutina')).toBeInTheDocument();
    expect(screen.getByText('Snídaně')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Replan' }));
    const updatedMorning = usePlanner.getState().doc?.blocks.find((b) => b.id === 'morning');
    const updatedBreakfast = usePlanner.getState().doc?.blocks.find((b) => b.id === 'breakfast');
    expect(updatedMorning).toMatchObject({ startMin: 10 * 60 + 15, endMin: 11 * 60 });
    expect(updatedBreakfast).toMatchObject({ startMin: 11 * 60, endMin: 12 * 60 });
  });

  it('shows interactive priority triage in Wake-Up dialog, defers weeded-out P4 task to Tomorrow, and restores on Undo', async () => {
    const today = todayISO();
    usePlanner.setState({
      settings: { ...DEFAULT_SETTINGS, language: 'en' },
      doc: {
        date: today,
        startHour: 6,
        endHour: 23,
        title: 'Timeboxing',
        quote: 'q',
        blocks: [
          { id: 'sleep-am', label: 'Spánek', startMin: 6 * 60, endMin: 7 * 60, color: CATEGORY.sleep, source: 'skeleton' },
          { id: 'morning', label: 'Ranní rutina', startMin: 7 * 60, endMin: 8 * 60, color: CATEGORY.routineRed, source: 'skeleton' },
          { id: 'breakfast', label: 'Snídaně', startMin: 8 * 60, endMin: 9 * 60, color: CATEGORY.meal, source: 'skeleton' },
          { id: 'lunch', label: 'Oběd', startMin: 12 * 60, endMin: 13 * 60, color: CATEGORY.meal, source: 'skeleton' },
          { id: 'dinner', label: 'Večeře', startMin: 18 * 60, endMin: 19 * 60, color: CATEGORY.meal, source: 'skeleton' },
          { id: 'evening', label: 'Večerní rutina', startMin: 20 * 60, endMin: 21 * 60, color: CATEGORY.routineGreen, source: 'skeleton' },
          { id: 'p4-heavy', label: 'Low prio heavy', startMin: 9 * 60, endMin: 12 * 60, color: CATEGORY.anki, source: 'todoist', sourceId: 'td-p4', priority: 4 },
          { id: 'p1-exam', label: 'Critical exam', startMin: 15 * 60, endMin: 17 * 60, color: CATEGORY.anki, source: 'todoist', sourceId: 'td-p1', priority: 1 },
        ],
        hiddenTodoistIds: [],
        hiddenCalendarEventIds: [],
      },
    });

    render(<Toolbar />);
    await userEvent.click(screen.getByRole('button', { name: 'I woke up now' }));
    const timeInput = screen.getByLabelText('Wake-up time') as HTMLInputElement;
    fireEvent.change(timeInput, { target: { value: '12:30' } });

    // Low prio heavy block is weeded out while Critical exam stays kept
    expect(screen.getByText(/Weeded out/i)).toBeInTheDocument();
    expect(screen.getByText('Low prio heavy')).toBeInTheDocument();
    expect(screen.getByText('Critical exam')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Replan' }));

    // P1 survived on grid; P4 was removed & deferred to tomorrow
    expect(usePlanner.getState().doc?.blocks.find((b) => b.id === 'p1-exam')).toBeTruthy();
    expect(usePlanner.getState().doc?.blocks.find((b) => b.id === 'p4-heavy')).toBeUndefined();

    // 1-click Undo restores the original schedule completely
    await userEvent.click(screen.getByRole('button', { name: 'Undo replan' }));
    expect(usePlanner.getState().doc?.blocks.find((b) => b.id === 'p4-heavy')).toMatchObject({
      startMin: 9 * 60,
      endMin: 12 * 60,
    });
  });
});
