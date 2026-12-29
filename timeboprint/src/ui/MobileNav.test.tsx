import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookConfig, SecretsStatus } from '../../shared/types.ts';
import { api } from '../api/client';
import { CATEGORY, DEFAULT_SETTINGS } from '../constants';
import { resetStoreTimersForTest, todayISO, usePlanner } from '../store/usePlanner';
import { Planner } from './Planner';

const SECRETS: SecretsStatus = {
  hasTodoistToken: true,
  todoistUserIdDetected: 'u1',
  hasGoogleCredentials: false,
  googleClientId: '',
  googleConnected: true,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
  hasTmdbKey: true,
};

const SAMPLE_BOOK: BookConfig = {
  id: 'book-1',
  title: 'Duna',
  author: 'Frank Herbert',
  coverUrl: null,
  dominantColor: '#c85a28',
  palette: ['#c85a28'],
};

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  const today = todayISO();
  usePlanner.setState({
    doc: {
      date: today,
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [
        { id: 'sleep', label: 'Spánek', startMin: 6 * 60, endMin: 7 * 60, color: CATEGORY.sleep, source: 'skeleton' },
        { id: 'morning', label: 'Ranní rutina', startMin: 7 * 60, endMin: 8 * 60 + 30, color: CATEGORY.routineRed, source: 'skeleton' },
      ],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      language: 'cs',
      books: [SAMPLE_BOOK],
      tvShows: [],
    },
    secretsStatus: SECRETS,
    birthdays: ['Alice'],
    upcomingBirthdays: {
      today: ['Alice'],
      nextWeek: [{ name: 'Bob', date: '2026-12-31' }],
      thisMonth: [],
    },
    allDayEvents: [{ id: 'ad1', summary: 'Team Offsite', calendarId: 'c1', calendarName: 'Work', color: '#2563eb' }],
    todoistProjects: [{ id: 'p1', name: 'Work', color: '#4073ff' }],
    todoistTasks: [
      {
        id: 't1',
        content: 'Task one',
        projectId: 'p1',
        projectName: 'Work',
        projectColor: '#4073ff',
        priority: 1,
        dueDate: today,
        dueTimeMin: null,
        hasTime: false,
        durationMin: 30,
        isRecurring: false,
        assigneeId: null,
      },
      {
        id: 't2',
        content: 'Overdue task',
        projectId: 'p1',
        projectName: 'Work',
        projectColor: '#4073ff',
        priority: 2,
        dueDate: '2020-01-01',
        dueTimeMin: null,
        hasTime: false,
        durationMin: 15,
        isRecurring: false,
        assigneeId: null,
      },
    ],
    tvAiringByDate: {},
    selectedId: null,
    creator: null,
  });
});

describe('MobileNav, MobileSummaryPanel & touch ergonomics', () => {
  it('renders 3-tab bottom bar with Todoist pending badge and switches between Day, Tasks, and Media & Summary views', async () => {
    const { container } = render(<Planner />);
    const stage = container.querySelector('.stage') as HTMLElement;
    expect(stage.dataset.mobileTab).toBe('day');

    // Bottom navigation renders Den, Úkoly (2), and Média
    const nav = screen.getByRole('navigation', { name: 'Mobilní navigace' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Den' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Úkoly (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Média & Souhrn' })).toBeInTheDocument();

    // Floating + Quick Add FAB opens Quick Add on Day tab
    const fab = screen.getByRole('button', { name: 'Přidat blok' });
    await userEvent.click(fab);
    expect(usePlanner.getState().creator).not.toBeNull();
    act(() => {
      usePlanner.getState().cancelCreator();
    });

    // Switch to Úkoly tab -> hides FAB and updates data-mobile-tab
    await userEvent.click(screen.getByRole('button', { name: 'Úkoly (2)' }));
    expect(stage.dataset.mobileTab).toBe('tasks');
    expect(screen.queryByRole('button', { name: 'Přidat blok' })).toBeNull();

    // Switch to Média & Souhrn -> mounts MobileSummaryPanel with books, wake-up replan & events
    await userEvent.click(screen.getByRole('button', { name: 'Média & Souhrn' }));
    expect(stage.dataset.mobileTab).toBe('media');
    expect(screen.getByRole('region', { name: 'Média & Souhrn' })).toBeInTheDocument();
    expect(screen.getByText('Duna')).toBeInTheDocument();
    expect(screen.getByLabelText('Čas probuzení')).toBeInTheDocument();

    // 1-tap "+ 15 min" on book schedules reading block and returns to Day tab
    await userEvent.click(screen.getByRole('button', { name: '+ 15 min' }));
    expect(usePlanner.getState().doc!.blocks.some((b) => b.sourceId === 'book:book-1')).toBe(true);
    expect(stage.dataset.mobileTab).toBe('day');
  });

  it('opens Quick Add on clean touch tap on empty grid cell without triggering on vertical touch scroll', () => {
    const { container } = render(<Planner />);
    const grid = container.querySelector('.grid') as HTMLElement;
    const blocks = container.querySelector('.blocks') as HTMLElement;
    blocks.getBoundingClientRect = () =>
      ({ left: 40, top: 0, right: 360, bottom: 18 * 48, width: 320, height: 18 * 48, x: 40, y: 0, toJSON() {} }) as DOMRect;

    // Vertical scroll drag > 10px must NOT open Quick Add
    fireEvent.pointerDown(grid, { button: 0, pointerType: 'touch', clientX: 160, clientY: 100 });
    fireEvent.pointerMove(window, { pointerType: 'touch', clientX: 160, clientY: 160 });
    fireEvent.pointerUp(window, { pointerType: 'touch', clientX: 160, clientY: 160 });
    expect(usePlanner.getState().creator).toBeNull();

    // Clean touch tap opens Quick Add at tapped 15-min slot
    fireEvent.pointerDown(grid, { button: 0, pointerType: 'touch', clientX: 200, clientY: 48 * 4 + 20 });
    fireEvent.pointerUp(window, { pointerType: 'touch', clientX: 200, clientY: 48 * 4 + 20 });
    expect(usePlanner.getState().creator).toMatchObject({
      startMin: 10 * 60 + 30,
      durationMin: 15,
      anchorRect: null,
    });
  });
});
