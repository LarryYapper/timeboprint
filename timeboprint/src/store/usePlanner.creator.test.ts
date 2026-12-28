import { describe, it, expect, beforeEach, vi } from 'vitest';
import { usePlanner, resetStoreTimersForTest } from './usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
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
    settings: DEFAULT_SETTINGS,
    secretsStatus: {
      hasTodoistToken: true,
      todoistUserIdDetected: 'u1',
      hasGoogleCredentials: false,
      googleClientId: '',
      googleConnected: false,
      googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
    },
    creator: null,
    creatorPreview: null,
  });
});

describe('openCreator', () => {
  it('opens creator with snapped start time and default 30m duration', () => {
    usePlanner.getState().openCreator(9 * 60 + 30);
    expect(usePlanner.getState().creator).toMatchObject({
      startMin: 9 * 60 + 30,
      durationMin: 30,
    });
  });

  it('falls back to the start of the day with no argument', () => {
    usePlanner.getState().openCreator();
    expect(usePlanner.getState().creator?.startMin).toBe(6 * 60);
  });

  it('clamps a time past the end of the day back inside it', () => {
    usePlanner.getState().openCreator(30 * 60);
    expect(usePlanner.getState().creator?.startMin).toBe(23 * 60 + 52.5);
  });
});

describe('commitCreator', () => {
  it('creates a timeboxing-only manual block by default', async () => {
    const createSpy = vi.spyOn(api, 'createTodoistTask');
    usePlanner.getState().openCreator(8 * 60);
    await usePlanner.getState().commitCreator({
      label: 'Focus',
      startMin: 10 * 60 + 15,
      durationMin: 30,
    });
    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.startMin).toBe(10 * 60 + 15);
    expect(added.endMin - added.startMin).toBe(30);
    expect(added.label).toBe('Focus');
    expect(added.source).toBe('manual');
    expect(createSpy).not.toHaveBeenCalled();
    expect(usePlanner.getState().creator).toBeNull();
  });

  it('creates a Todoist task with priority and project when addToTodoist is opted in', async () => {
    vi.spyOn(api, 'createTodoistTask').mockResolvedValue({
      task: {
        id: 'td-99',
        content: 'Call Alice',
        projectId: 'p1',
        projectName: 'Inbox',
        projectColor: '#4073ff',
        priority: 1,
        dueDate: '2026-06-03',
        dueTimeMin: 10 * 60 + 15,
        hasTime: true,
        durationMin: 30,
        isRecurring: false,
        assigneeId: null,
      },
    });

    await usePlanner.getState().commitCreator({
      label: 'Call Alice',
      startMin: 10 * 60 + 15,
      durationMin: 30,
      addToTodoist: true,
      projectId: 'p1',
      priority: 1,
    });
    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.source).toBe('todoist');
    expect(added.sourceId).toBe('td-99');
    expect(added.priority).toBe(1);
  });

  it('keeps creator open and advances startMin in batch mode (keepOpenForNext)', async () => {
    usePlanner.getState().openCreator({ startMin: 9 * 60, durationMin: 45 });
    await usePlanner.getState().commitCreator({
      label: 'Batch 1',
      startMin: 9 * 60,
      durationMin: 45,
      keepOpenForNext: true,
    });
    expect(usePlanner.getState().doc!.blocks).toHaveLength(1);
    expect(usePlanner.getState().creator).toMatchObject({
      startMin: 9 * 60 + 45,
      durationMin: 30,
    });
  });

  it('keeps the whole block inside the printed day', async () => {
    await usePlanner.getState().commitCreator({
      label: 'Late',
      startMin: 23 * 60 + 45,
      durationMin: 120,
    });
    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.startMin).toBe(23 * 60 + 45);
    expect(added.endMin - added.startMin).toBe(15);
  });

  it('syncs a resize made while Todoist task creation is still in-flight', async () => {
    vi.useFakeTimers();
    let resolveCreate!: (val: { task: {
      id: string;
      content: string;
      projectId: string;
      projectName: string;
      projectColor: string;
      priority: 1 | 2 | 3 | 4;
      dueDate: string | null;
      dueTimeMin: number | null;
      hasTime: boolean;
      durationMin: number | null;
      isRecurring: boolean;
      assigneeId: string | null;
    } }) => void;

    vi.spyOn(api, 'createTodoistTask').mockImplementation(
      () => new Promise((res) => { resolveCreate = res; }),
    );
    const scheduleSpy = vi.spyOn(api, 'scheduleTodoistTask').mockResolvedValue({ ok: true });

    const commitPromise = usePlanner.getState().commitCreator({
      label: 'In-flight resize',
      startMin: 17 * 60 + 45,
      durationMin: 15,
      addToTodoist: true,
    });

    // Resize the optimistic block to a 7.5-min half block before createTodoistTask resolves
    const tempBlock = usePlanner.getState().doc!.blocks[0];
    usePlanner.getState().resize(tempBlock.id, { startMin: 17 * 60 + 52.5 });

    resolveCreate({
      task: {
        id: 'td-flight',
        content: 'In-flight resize',
        projectId: 'p1',
        projectName: 'Inbox',
        projectColor: '#808080',
        priority: 4,
        dueDate: '2026-06-03',
        dueTimeMin: 17 * 60 + 45,
        hasTime: true,
        durationMin: 15,
        isRecurring: false,
        assigneeId: null,
      },
    });
    await commitPromise;
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    expect(scheduleSpy).toHaveBeenCalledWith('td-flight', {
      action: 'schedule',
      date: '2026-06-03',
      startMin: 17 * 60 + 52.5,
      durationMin: 7.5,
      isRecurring: false,
    });
  });
});

describe('cancelCreator', () => {
  it('closes the popup without creating a block', () => {
    usePlanner.getState().openCreator(9 * 60);
    usePlanner.getState().cancelCreator();
    expect(usePlanner.getState().creator).toBeNull();
    expect(usePlanner.getState().doc!.blocks).toHaveLength(0);
  });
});
