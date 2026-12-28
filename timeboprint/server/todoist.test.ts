// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/defaults.ts';
import { toRfc3339InZone } from '../shared/date.ts';
import {
  createTaskInTodoist,
  parseTodoistDue,
  parseTodoistDuration,
  syncTodoist,
  todoistDuration,
  toUiPriority,
  updateTaskScheduleInTodoist,
} from './todoist.ts';

describe('half-quarter (7.5 min) blocks round-trip through Todoist whole minutes', () => {
  it('rounds durations up to whole minutes and snaps them back on read', () => {
    expect(todoistDuration(7.5)).toBe(8);
    expect(todoistDuration(22.5)).toBe(23);
    expect(todoistDuration(30)).toBe(30);
    expect(parseTodoistDuration({ amount: 8, unit: 'minute' })).toBe(7.5);
    expect(parseTodoistDuration({ amount: 23, unit: 'minute' })).toBe(22.5);
  });

  it('writes half-quarter start times as whole-minute RFC3339 timestamps', () => {
    expect(toRfc3339InZone('2026-06-03', 9 * 60 + 7.5, 'UTC')).toBe('2026-06-03T09:08:00+00:00');
  });
});

describe('server/todoist', () => {
  afterEach(() => vi.restoreAllMocks());

  it('parses Todoist API v1 timed due.date with or without offset, and date-only due.date', () => {
    // API v1 puts datetime directly in due.date
    const timedLocal = parseTodoistDue({ date: '2026-06-07T09:30:00' }, 'Europe/Prague');
    expect(timedLocal).toEqual({
      dueDate: '2026-06-07',
      dueTimeMin: 9 * 60 + 30,
      hasTime: true,
      isRecurring: false,
      dueString: undefined,
    });

    // UTC Z offset converted to Europe/Prague (CEST +2h)
    const timedUtc = parseTodoistDue({ date: '2026-06-07T22:30:00Z', is_recurring: true }, 'Europe/Prague');
    expect(timedUtc.dueDate).toBe('2026-06-08');
    expect(timedUtc.dueTimeMin).toBe(30);
    expect(timedUtc.hasTime).toBe(true);
    expect(timedUtc.isRecurring).toBe(true);

    // Date-only
    const dateOnly = parseTodoistDue({ date: '2026-06-07' }, 'Europe/Prague');
    expect(dateOnly.dueDate).toBe('2026-06-07');
    expect(dateOnly.hasTime).toBe(false);
    expect(dateOnly.dueTimeMin).toBeNull();
  });

  it('inverts API priority (4 -> P1, 1 -> P4)', () => {
    expect(toUiPriority(4)).toBe(1);
    expect(toUiPriority(3)).toBe(2);
    expect(toUiPriority(2)).toBe(3);
    expect(toUiPriority(1)).toBe(4);
  });

  it('syncs tasks with project exclusions, assigned-only rules, and priority mapping', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/v1/tasks')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            results: [
              { id: 't1', content: 'Urgent', project_id: 'p-work', priority: 4, due: { date: '2026-06-07T09:00:00' }, duration: { amount: 45, unit: 'minute' } },
              { id: 't1b', content: 'Coworker Work Task', project_id: 'p-work', responsible_uid: 'u2', priority: 1, due: { date: '2026-06-07' } },
              { id: 't2', content: 'Habit', project_id: 'p-hab', priority: 1, due: { date: '2026-06-07' } },
              { id: 't3', content: 'Mine', project_id: 'p-del', responsible_uid: 'u1', due: { date: '2026-06-07' } },
              { id: 't4', content: 'Theirs', project_id: 'p-del', responsible_uid: 'u2', due: { date: '2026-06-07' } },
            ],
            next_cursor: null,
          }),
        } as Response;
      }
      if (url.includes('/api/v1/projects')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            results: [
              { id: 'p-work', name: 'Work', color: 'blue' },
              { id: 'p-hab', name: '🔄 Zvykovník', color: 'green' },
              { id: 'p-del', name: 'Delegované úkoly', color: 'orange' },
            ],
            next_cursor: null,
          }),
        } as Response;
      }
      if (url.includes('/api/v1/user')) {
        return { ok: true, status: 200, json: async () => ({ id: 'u1' }) } as Response;
      }
      throw new Error(`Unexpected URL ${url}`);
    }));

    const res = await syncTodoist('TOK', { timeZone: 'Europe/Prague', settings: DEFAULT_SETTINGS });
    expect(res.detectedUserId).toBe('u1');
    expect(res.tasks.map((t) => t.id)).toEqual(['t1', 't3']);
    expect(res.tasks[0].priority).toBe(1);
    expect(res.tasks[0].durationMin).toBe(45);
    expect(res.tasks[0].hasTime).toBe(true);
  });

  it('protects recurring tasks from due_datetime / due_date overwrites', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '{}' } as Response);
    vi.stubGlobal('fetch', fetchMock);

    // Recurring schedule: sends ONLY duration, never due_datetime
    const r1 = await updateTaskScheduleInTodoist('TOK', 't-rec', {
      action: 'schedule',
      date: '2026-06-07',
      startMin: 600,
      durationMin: 30,
      isRecurring: true,
      timeZone: 'Europe/Prague',
    });
    expect(r1.skippedRecurrence).toBe(true);
    const body1 = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body1).toEqual({ duration: 30, duration_unit: 'minute' });

    // Recurring unschedule/defer: zero API mutation
    fetchMock.mockClear();
    const r2 = await updateTaskScheduleInTodoist('TOK', 't-rec', {
      action: 'defer',
      date: '2026-06-08',
      isRecurring: true,
      timeZone: 'Europe/Prague',
    });
    expect(r2.skippedRecurrence).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    // Non-recurring schedule: sends due_datetime in RFC3339 + duration
    await updateTaskScheduleInTodoist('TOK', 't-norm', {
      action: 'schedule',
      date: '2026-06-07',
      startMin: 600,
      durationMin: 45,
      isRecurring: false,
      timeZone: 'Europe/Prague',
    });
    const body3 = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body3).toEqual({
      due_datetime: '2026-06-07T10:00:00+02:00',
      duration: 45,
      duration_unit: 'minute',
    });

    // Clear due date
    fetchMock.mockClear();
    await updateTaskScheduleInTodoist('TOK', 't-norm', {
      action: 'clear_due',
      isRecurring: false,
      timeZone: 'Europe/Prague',
    });
    const body4 = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body4).toEqual({ due_string: 'no date' });
  });

  it('creates a task with local RFC3339 due_datetime and duration', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        id: 'new-1',
        content: 'New task',
        project_id: 'p1',
        priority: 1,
        due: { date: '2026-06-07T17:00:00+02:00' },
        duration: { amount: 60, unit: 'minute' },
      }),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    const created = await createTaskInTodoist('TOK', {
      content: 'New task',
      projectId: 'p1',
      priority: 1,
      date: '2026-06-07',
      startMin: 17 * 60,
      durationMin: 60,
      timeZone: 'Europe/Prague',
      projects: [{ id: 'p1', name: 'Work', color: '#4073ff' }],
    });

    expect(created.id).toBe('new-1');
    expect(created.projectName).toBe('Work');
    expect(created.durationMin).toBe(60);
    const sentBody = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(sentBody).toEqual({
      content: 'New task',
      project_id: 'p1',
      priority: 4,
      due_datetime: '2026-06-07T17:00:00+02:00',
      duration: 60,
      duration_unit: 'minute',
    });
  });
});
