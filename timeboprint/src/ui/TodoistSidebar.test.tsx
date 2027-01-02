import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDaysISO } from '../../shared/date.ts';
import { TodoistSidebar } from './TodoistSidebar';
import { todayISO, usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  vi.spyOn(api, 'scheduleTodoistTask').mockResolvedValue({ ok: true });
  vi.spyOn(api, 'closeTodoistTask').mockResolvedValue({ ok: true });
  const today = todayISO();
  usePlanner.setState({
    doc: {
      date: today,
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
    secretsStatus: {
      hasTodoistToken: true,
      todoistUserIdDetected: 'u1',
      hasGoogleCredentials: false,
      googleClientId: '',
      googleConnected: false,
      googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
    },
    todoistProjects: [{ id: 'p1', name: 'Work', color: '#4073ff' }],
    todoistTasks: [
      {
        id: 'over-1',
        content: 'Check [SuggestArr](https://github.com/example/SuggestArr)',
        projectId: 'p1',
        projectName: 'Work',
        projectColor: '#4073ff',
        priority: 1,
        dueDate: '2020-01-01',
        dueTimeMin: null,
        hasTime: false,
        durationMin: 30,
        isRecurring: false,
        assigneeId: null,
      },
      {
        id: 'tod-1',
        content: 'Review PR',
        projectId: 'p1',
        projectName: 'Work',
        projectColor: '#4073ff',
        priority: 2,
        dueDate: today,
        dueTimeMin: null,
        hasTime: false,
        durationMin: 15,
        isRecurring: true,
        assigneeId: null,
      },
    ],
  });
});

describe('TodoistSidebar', () => {
  it('renders clickable links, direct mini-buttons, and instant Reschedule popover', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<TodoistSidebar />);

    // Link inside markdown title is directly clickable
    const link = screen.getByRole('link', { name: 'SuggestArr' }) as HTMLAnchorElement;
    expect(link.href).toBe('https://github.com/example/SuggestArr');
    expect(link.target).toBe('_blank');

    // Overdue date renders in dd.mm. format (with full ISO in title)
    const overdueTag = screen.getByText('01.01.');
    expect(overdueTag).toHaveAttribute('title', '2020-01-01');
    expect(screen.queryByText('2020-01-01')).toBeNull();

    // Open Reschedule popover and defer to Tomorrow
    await userEvent.click(screen.getByLabelText('Reschedule Check [SuggestArr](https://github.com/example/SuggestArr)'));
    expect(screen.getByRole('dialog', { name: 'Reschedule task' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Tomorrow/ }));
    expect(api.scheduleTodoistTask).toHaveBeenCalledWith('over-1', {
      action: 'defer',
      date: addDaysISO(todayISO(), 1),
      isRecurring: false,
    });

    // Double-click / Open button in web mode
    act(() => {
      usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, language: 'en', todoistOpenTarget: 'web' } });
    });
    await userEvent.click(screen.getByLabelText('Open Review PR in Todoist'));
    expect(openSpy).toHaveBeenCalledWith(
      'https://app.todoist.com/app/task/tod-1',
      '_blank',
      'noopener,noreferrer',
    );

    openSpy.mockClear();
    fireEvent.doubleClick(screen.getByText('Review PR').closest('.task-card')!);
    expect(openSpy).toHaveBeenCalledWith(
      'https://app.todoist.com/app/task/tod-1',
      '_blank',
      'noopener,noreferrer',
    );

    // Quick place Review PR onto the grid
    await userEvent.click(screen.getByLabelText('Schedule Review PR'));
    expect(usePlanner.getState().doc!.blocks.some((b) => b.sourceId === 'tod-1')).toBe(true);
  });

  it('shows blocks trimmed by wake-up replan in a dedicated Todoist sidebar section and restores or dismisses them', async () => {
    const today = todayISO();
    usePlanner.setState({
      doc: {
        date: today,
        startHour: 6,
        endHour: 23,
        title: 'Timeboxing',
        quote: 'q',
        blocks: [],
        hiddenTodoistIds: [],
        hiddenCalendarEventIds: [],
        replanCutBlocks: [
          {
            block: {
              id: 'cut-1',
              label: 'Heavy P4 Task',
              startMin: 10 * 60,
              endMin: 11 * 60,
              color: '#e05a47',
              source: 'todoist',
              sourceId: 'td-cut-1',
              priority: 4,
            },
            action: 'tomorrow',
            cutAt: '2026-12-18T09:00:00.000Z',
          },
          {
            block: {
              id: 'cut-2',
              label: 'Extra Snack',
              startMin: 15 * 60,
              endMin: 15 * 60 + 15,
              color: '#e5a037',
              source: 'manual',
            },
            action: 'unschedule',
            cutAt: '2026-12-18T09:00:00.000Z',
          },
        ],
      },
      settings: { ...DEFAULT_SETTINGS, language: 'en' },
    });

    render(<TodoistSidebar />);
    expect(screen.getByText(/Trimmed by replan \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText('Heavy P4 Task')).toBeInTheDocument();
    expect(screen.getByText('→ Tomorrow')).toBeInTheDocument();
    expect(screen.getByText('Extra Snack')).toBeInTheDocument();
    expect(screen.getByText('Unscheduled')).toBeInTheDocument();

    // Restore Heavy P4 Task back onto today's grid
    await userEvent.click(screen.getByLabelText('Restore Heavy P4 Task to today’s grid'));
    expect(usePlanner.getState().doc!.blocks.some((b) => b.id === 'cut-1')).toBe(true);
    expect(usePlanner.getState().doc!.replanCutBlocks?.map((c) => c.block.id)).toEqual(['cut-2']);

    // Dismiss Extra Snack from the trimmed section
    await userEvent.click(screen.getByLabelText('Dismiss Extra Snack from trimmed list'));
    expect(usePlanner.getState().doc!.replanCutBlocks).toBeUndefined();
    expect(screen.queryByText(/Trimmed by replan/i)).toBeNull();
  });
});
