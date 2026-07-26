import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../integrations/todoist', () => ({
  fetchAllTasks: vi.fn(),
  fetchProjects: vi.fn(),
  fetchUserId: vi.fn().mockResolvedValue(null),
  deleteTask: vi.fn(),
  TodoistError: class TodoistError extends Error {},
}));

import { usePlanner } from './usePlanner';
import { fetchAllTasks, fetchProjects, deleteTask, TodoistError } from '../integrations/todoist';
import type { TodoistTask } from '../integrations/todoist';
import { DEFAULT_SETTINGS } from '../constants';
import { addDaysISO } from '../core/todoistImport';
import type { Block, DayDoc } from '../core/model';

function realTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const fetchMock = vi.mocked(fetchAllTasks);
const projectsMock = vi.mocked(fetchProjects);

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  projectsMock.mockReset();
  projectsMock.mockResolvedValue([]); // no projects unless a test says otherwise
  usePlanner.setState({ doc: null, importing: false, importError: null, settings: DEFAULT_SETTINGS });
});

const timed = (id: string, date: string, projectId?: string): TodoistTask => ({
  id, content: id, project_id: projectId, due: { date, datetime: `${date}T09:00:00` },
});

describe('auto-import', () => {
  it('imports on openDate when a token is set, stamping todoistImportedAt', async () => {
    fetchMock.mockResolvedValue([timed('t1', '2026-06-07')]);
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' });

    usePlanner.getState().openDate('2026-06-07');
    await vi.waitFor(() => {
      const doc = usePlanner.getState().doc!;
      expect(doc.blocks.some((b) => b.sourceId === 't1')).toBe(true);
      expect(doc.todoistImportedAt).toBeTruthy();
    });
  });

  it('does not re-import a day that already has todoistImportedAt', async () => {
    fetchMock.mockResolvedValue([timed('t1', '2026-06-07')]);
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' });
    usePlanner.getState().openDate('2026-06-07');
    await vi.waitFor(() => expect(usePlanner.getState().doc!.todoistImportedAt).toBeTruthy());

    fetchMock.mockClear();
    usePlanner.getState().openDate('2026-06-07'); // reopen same day
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does nothing when no token is set', async () => {
    usePlanner.getState().openDate('2026-06-07');
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(usePlanner.getState().doc!.todoistImportedAt).toBeUndefined();
  });

  it('does not import tasks from an excluded project', async () => {
    fetchMock.mockResolvedValue([timed('keep', '2026-06-07'), timed('skip', '2026-06-07', 'p-hab')]);
    projectsMock.mockResolvedValue([{ id: 'p-hab', name: 'Zvykovník' }]);
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' }); // excludedTodoistProjects defaults to ['Zvykovník']

    usePlanner.getState().openDate('2026-06-07');
    await vi.waitFor(() => expect(usePlanner.getState().doc!.todoistImportedAt).toBeTruthy());
    const ids = usePlanner.getState().doc!.blocks.map((b) => b.sourceId);
    expect(ids).toContain('keep');
    expect(ids).not.toContain('skip');
  });

  it('sets importError on failure and leaves todoistImportedAt empty', async () => {
    fetchMock.mockRejectedValue(new TodoistError('nope'));
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' });
    usePlanner.getState().openDate('2026-06-07');
    await vi.waitFor(() => expect(usePlanner.getState().importError).toBe('nope'));
    expect(usePlanner.getState().doc!.todoistImportedAt).toBeUndefined();
  });
});

describe('manual refresh', () => {
  it('re-imports the open day even after it was already imported', async () => {
    fetchMock.mockResolvedValue([timed('new1', '2026-06-07')]);
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' });
    usePlanner.setState({
      doc: {
        date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
        blocks: [], unscheduled: [], todoistImportedAt: '2026-06-06T00:00:00.000Z',
      },
    });

    usePlanner.getState().refreshImport();
    await vi.waitFor(() =>
      expect(usePlanner.getState().doc!.blocks.some((b) => b.sourceId === 'new1')).toBe(true),
    );
  });

  it('is a no-op when there is no open day', () => {
    usePlanner.setState({ doc: null });
    usePlanner.getState().refreshImport();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('purges already-imported tasks that now belong to an excluded project', async () => {
    fetchMock.mockResolvedValue([timed('keep', '2026-06-07'), timed('hab', '2026-06-07', 'p-hab')]);
    projectsMock.mockResolvedValue([{ id: 'p-hab', name: '🔄 Zvykovník' }]);
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' }); // excludes ['Zvykovník'] by default
    usePlanner.setState({
      doc: {
        date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
        blocks: [], unscheduled: [trayBlock('hab')], todoistImportedAt: '2026-06-06T00:00:00.000Z',
      },
      importHorizon: 'today',
    });

    usePlanner.getState().refreshImport();
    await vi.waitFor(() => {
      const ids = usePlanner.getState().doc!.unscheduled!.map((b) => b.sourceId);
      expect(ids).not.toContain('hab'); // the stale excluded task is removed from the tray
    });
  });
});

describe('import horizon toggle', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.setState({ doc: null, importHorizon: 'today', settings: DEFAULT_SETTINGS });
  });

  it('defaults to today', () => {
    expect(usePlanner.getState().importHorizon).toBe('today');
  });

  it('setImportHorizon("tomorrow") sets the field and jumps the sheet to tomorrow', () => {
    usePlanner.getState().setImportHorizon('tomorrow');
    expect(usePlanner.getState().importHorizon).toBe('tomorrow');
    expect(usePlanner.getState().doc!.date).toBe(addDaysISO(realTodayISO(), 1));
  });

  it('setImportHorizon("today") jumps the sheet back to today', () => {
    usePlanner.getState().setImportHorizon('tomorrow');
    usePlanner.getState().setImportHorizon('today');
    expect(usePlanner.getState().importHorizon).toBe('today');
    expect(usePlanner.getState().doc!.date).toBe(realTodayISO());
  });
});

function trayBlock(id: string): Block {
  return { id, label: id, startMin: 360, endMin: 390, colStart: 0, colSpan: 2, color: '#ccc', source: 'todoist', sourceId: id };
}

describe('tray actions', () => {
  beforeEach(() => {
    const doc: DayDoc = {
      date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
      blocks: [], unscheduled: [trayBlock('a'), trayBlock('b')],
    };
    usePlanner.setState({ doc });
  });

  it('scheduleFromTray moves a block to the grid with snapped start/clamped column', () => {
    usePlanner.getState().scheduleFromTray('a', { startMin: 547, colStart: 1 });
    const doc = usePlanner.getState().doc!;
    expect(doc.unscheduled!.map((b) => b.id)).toEqual(['b']);
    const placed = doc.blocks.find((b) => b.id === 'a')!;
    expect(placed.startMin).toBe(540); // 547 snapped to 540
    expect(placed.endMin).toBe(570);   // 30-min duration preserved
    expect(placed.colStart).toBe(1);
  });

  it('discardFromTray removes a block without placing it', () => {
    usePlanner.getState().discardFromTray('a');
    const doc = usePlanner.getState().doc!;
    expect(doc.unscheduled!.map((b) => b.id)).toEqual(['b']);
    expect(doc.blocks).toHaveLength(0);
  });
});

describe('deleteFromTodoist', () => {
  const deleteMock = vi.mocked(deleteTask);

  beforeEach(() => {
    deleteMock.mockReset();
    localStorage.clear();
    const doc: DayDoc = {
      date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
      blocks: [], unscheduled: [trayBlock('a'), trayBlock('b')],
    };
    usePlanner.setState({ doc, settings: { ...DEFAULT_SETTINGS, todoistToken: 'TOK' } });
  });

  it('calls Todoist delete with the sourceId and drops the chip on success', async () => {
    deleteMock.mockResolvedValue(undefined);
    await usePlanner.getState().deleteFromTodoist('a');
    expect(deleteMock).toHaveBeenCalledWith('TOK', 'a'); // trayBlock sets sourceId = id
    expect(usePlanner.getState().doc!.unscheduled!.map((b) => b.id)).toEqual(['b']);
  });

  it('keeps the chip and sets importError when the delete fails', async () => {
    deleteMock.mockRejectedValue(new TodoistError('nope'));
    await usePlanner.getState().deleteFromTodoist('a');
    expect(usePlanner.getState().doc!.unscheduled!.map((b) => b.id)).toEqual(['a', 'b']);
    expect(usePlanner.getState().importError).toBe('nope');
  });

  it('is a no-op without a token', async () => {
    usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, todoistToken: undefined } });
    await usePlanner.getState().deleteFromTodoist('a');
    expect(deleteMock).not.toHaveBeenCalled();
    expect(usePlanner.getState().doc!.unscheduled!.map((b) => b.id)).toEqual(['a', 'b']);
  });
});
