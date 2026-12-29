import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usePlanner, resetStoreTimersForTest } from './usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';
import type { DayDoc, NormalizedTodoistTask, SecretsStatus } from '../../shared/types.ts';

const SECRETS_OK: SecretsStatus = {
  hasTodoistToken: true,
  todoistUserIdDetected: 'u1',
  hasGoogleCredentials: true,
  googleClientId: 'cid',
  googleConnected: true,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
};

const mkDay = (date = '2026-06-07'): DayDoc => ({
  date,
  startHour: 6,
  endHour: 23,
  title: 'Timeboxing',
  quote: 'q',
  blocks: [],
  hiddenTodoistIds: [],
  hiddenCalendarEventIds: [],
});

const mkTask = (part: Partial<NormalizedTodoistTask> & { id: string }): NormalizedTodoistTask => ({
  content: part.id,
  projectId: 'p1',
  projectName: 'Work',
  projectColor: '#4073ff',
  priority: 4,
  dueDate: '2026-06-07',
  dueTimeMin: null,
  hasTime: false,
  durationMin: 30,
  isRecurring: false,
  assigneeId: null,
  ...part,
});

describe('store/usePlanner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStoreTimersForTest();
    vi.restoreAllMocks();
    vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
    vi.spyOn(api, 'saveSettings').mockImplementation(async (p) => ({ ...DEFAULT_SETTINGS, ...p }));
    usePlanner.setState({
      doc: mkDay('2026-06-07'),
      settings: DEFAULT_SETTINGS,
      secretsStatus: SECRETS_OK,
      selectedId: null,
      colorMap: {},
      birthdays: [],
      allDayEvents: [],
      calendars: [],
      todoistTasks: [mkTask({ id: 't1', content: 'Write spec', durationMin: 45 })],
      todoistProjects: [{ id: 'p1', name: 'Work', color: '#4073ff' }],
      calendarSyncing: false,
      todoistSyncing: false,
      bannerError: null,
      warnings: [],
      taskSyncStatus: {},
      taskSyncError: {},
      dragPreview: null,
      creator: null,
      creatorPreview: null,
    });
  });

  afterEach(() => {
    resetStoreTimersForTest();
    vi.useRealTimers();
  });

  it('schedules a Todoist task on grid and debounces write-back to Todoist', async () => {
    const spy = vi.spyOn(api, 'scheduleTodoistTask').mockResolvedValue({ ok: true });

    usePlanner.getState().scheduleTaskOnGrid('t1', 9 * 60);
    expect(usePlanner.getState().doc!.blocks).toHaveLength(1);
    expect(usePlanner.getState().doc!.blocks[0]).toMatchObject({
      source: 'todoist',
      sourceId: 't1',
      startMin: 540,
      endMin: 585,
    });
    expect(usePlanner.getState().taskSyncStatus['t1']).toBe('syncing');
    expect(spy).not.toHaveBeenCalled();

    // Move again before debounce fires — only the final position should be sent
    usePlanner.getState().move('td:t1', { startMin: 10 * 60 });
    await vi.advanceTimersByTimeAsync(1300);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('t1', {
      action: 'schedule',
      date: '2026-06-07',
      startMin: 600,
      durationMin: 45,
      isRecurring: false,
    });
    expect(usePlanner.getState().taskSyncStatus['t1']).toBe('synced');
  });

  it('unschedules a Todoist block back to sidebar and strips due time in Todoist', async () => {
    const spy = vi.spyOn(api, 'scheduleTodoistTask').mockResolvedValue({ ok: true });
    usePlanner.getState().scheduleTaskOnGrid('t1', 9 * 60);
    await vi.advanceTimersByTimeAsync(1300);
    spy.mockClear();

    usePlanner.getState().unscheduleTodoistBlock('td:t1');
    await Promise.resolve();

    expect(usePlanner.getState().doc!.blocks).toHaveLength(0);
    expect(spy).toHaveBeenCalledWith('t1', {
      action: 'unschedule',
      date: '2026-06-07',
      isRecurring: false,
    });
  });

  it('defers a non-recurring task to tomorrow in Todoist and removes it from current sheet', async () => {
    const spy = vi.spyOn(api, 'scheduleTodoistTask').mockResolvedValue({ ok: true });
    usePlanner.getState().scheduleTaskOnGrid('t1', 9 * 60);

    usePlanner.getState().deferTodoistTask('t1');
    await Promise.resolve();

    expect(usePlanner.getState().doc!.blocks).toHaveLength(0);
    expect(usePlanner.getState().todoistTasks[0].dueDate).toBe('2026-06-08');
    expect(spy).toHaveBeenCalledWith('t1', {
      action: 'defer',
      date: '2026-06-08',
      isRecurring: false,
    });
  });

  it('preserves calendar blocks when calendar sync fails', async () => {
    const doc = {
      ...mkDay('2026-06-07'),
      blocks: [
        { id: 'cal:w:1', label: 'Standup', startMin: 540, endMin: 570, color: '#2563eb', source: 'calendar' as const, sourceId: 'cal:w:1' },
      ],
    };
    usePlanner.setState({ doc });
    vi.spyOn(api, 'syncCalendarDay').mockRejectedValue(new Error('Network down'));

    await usePlanner.getState().syncCalendar('2026-06-07');

    expect(usePlanner.getState().doc!.blocks).toHaveLength(1);
    expect(usePlanner.getState().bannerError).toBe('Network down');
  });

  it('deletes a Todoist task cleanly without stale snapshot overwrite', async () => {
    vi.spyOn(api, 'deleteTodoistTask').mockImplementation(async () => {
      // Simulate another block being added while delete is in-flight
      usePlanner.getState().addManualBlock({ startMin: 720, durMin: 30 }, 'Concurrent');
      return { ok: true };
    });

    usePlanner.getState().scheduleTaskOnGrid('t1', 9 * 60);
    await usePlanner.getState().deleteTodoistTaskPermanently('t1');

    const labels = usePlanner.getState().doc!.blocks.map((b) => b.label);
    expect(labels).toEqual(['Concurrent']);
    expect(usePlanner.getState().todoistTasks).toHaveLength(0);
  });

  it('leaves selectedId null after scheduling a Todoist task on the grid', () => {
    usePlanner.getState().scheduleTaskOnGrid('t1', 9 * 60);
    expect(usePlanner.getState().selectedId).toBeNull();
  });

  it('completes a Todoist task optimistically while keeping it marked completed on the sheet, and rolls back on API failure', async () => {
    const closeSpy = vi.spyOn(api, 'closeTodoistTask').mockResolvedValue({ ok: true });
    usePlanner.getState().scheduleTaskOnGrid('t1', 9 * 60);

    await usePlanner.getState().completeTodoistTask('t1');
    expect(closeSpy).toHaveBeenCalledWith('t1');
    expect(usePlanner.getState().doc!.blocks).toHaveLength(1);
    expect(usePlanner.getState().doc!.blocks[0].sourceId).toBe('t1');
    expect(usePlanner.getState().doc!.blocks[0].completed).toBe(true);
    expect(usePlanner.getState().todoistTasks).toHaveLength(0);

    // Re-seed and test rollback on failure
    usePlanner.setState({
      todoistTasks: [mkTask({ id: 't2', content: 'Fail close', durationMin: 30 })],
    });
    usePlanner.getState().scheduleTaskOnGrid('t2', 10 * 60);
    closeSpy.mockRejectedValueOnce(new Error('Todoist offline'));

    await usePlanner.getState().completeTodoistTask('t2');
    expect(usePlanner.getState().bannerError).toBe('Todoist offline');
    expect(usePlanner.getState().todoistTasks.map((t) => t.id)).toEqual(['t2']);
    const t2Block = usePlanner.getState().doc!.blocks.find((b) => b.sourceId === 't2');
    expect(t2Block).toBeDefined();
    expect(t2Block?.completed).toBeFalsy();
  });
});
