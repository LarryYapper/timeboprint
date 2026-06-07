import { describe, it, expect } from 'vitest';
import { selectForDay, mapTask, mergeImport, selectImportableTasks } from './todoistImport';
import type { TodoistTask, TodoistProject } from '../integrations/todoist';
import type { DayDoc } from './model';

const task = (id: string, date?: string): TodoistTask => ({
  id,
  content: id,
  due: date ? { date } : undefined,
});

describe('selectForDay', () => {
  const today = '2026-06-07';

  it('keeps tasks due on the planner date', () => {
    const out = selectForDay([task('a', '2026-06-07'), task('b', '2026-06-08')], '2026-06-07', today);
    expect(out.map((t) => t.id)).toEqual(['a']);
  });

  it('keeps overdue tasks only when the planner date is today', () => {
    const overdue = task('old', '2026-06-01');
    expect(selectForDay([overdue], '2026-06-07', today).map((t) => t.id)).toEqual(['old']);
    expect(selectForDay([overdue], '2026-06-10', today)).toEqual([]);
  });

  it('drops future tasks and tasks with no due date', () => {
    const out = selectForDay([task('future', '2026-06-09'), task('nodue')], '2026-06-07', today);
    expect(out).toEqual([]);
  });
});

const RANGE = { startHour: 6, endHour: 23 };

describe('mapTask', () => {
  it('places a timed in-range task on the grid with snapped start/end', () => {
    const t: TodoistTask = {
      id: 'x1', content: 'Standup',
      due: { date: '2026-06-07', datetime: '2026-06-07T09:08:00' },
    };
    const { block, place } = mapTask(t, RANGE);
    expect(place).toBe('grid');
    expect(block.startMin).toBe(9 * 60 + 15); // 09:08 snapped to 09:15
    expect(block.endMin).toBe(block.startMin + 30); // default duration
    expect(block.source).toBe('todoist');
    expect(block.sourceId).toBe('x1');
    expect(block.label).toBe('Standup');
  });

  it('honors duration in minutes and in hours', () => {
    const mins = mapTask(
      { id: 'm', content: 'm', due: { date: '2026-06-07', datetime: '2026-06-07T10:00:00' }, duration: { amount: 45, unit: 'minute' } },
      RANGE,
    );
    expect(mins.block.endMin - mins.block.startMin).toBe(45);

    const hrs = mapTask(
      { id: 'h', content: 'h', due: { date: '2026-06-07', datetime: '2026-06-07T10:00:00' }, duration: { amount: 2, unit: 'hour' } },
      RANGE,
    );
    expect(hrs.block.endMin - hrs.block.startMin).toBe(120);
  });

  it('sends a timed-but-out-of-range task to the tray', () => {
    const t: TodoistTask = {
      id: 'late', content: 'Late', due: { date: '2026-06-07', datetime: '2026-06-07T03:00:00' },
    };
    expect(mapTask(t, RANGE).place).toBe('tray');
  });

  it('sends an untimed (date-only) task to the tray with a default size', () => {
    const { block, place } = mapTask({ id: 'u', content: 'U', due: { date: '2026-06-07' } }, RANGE);
    expect(place).toBe('tray');
    expect(block.startMin).toBe(6 * 60);
    expect(block.endMin).toBe(6 * 60 + 30);
  });
});

const baseDoc = (): DayDoc => ({
  date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
  blocks: [], unscheduled: [],
});

describe('mergeImport', () => {
  const today = '2026-06-07';

  it('adds timed tasks to blocks and untimed tasks to the tray', () => {
    const tasks: TodoistTask[] = [
      { id: 'timed', content: 'Timed', due: { date: '2026-06-07', datetime: '2026-06-07T09:00:00' } },
      { id: 'untimed', content: 'Untimed', due: { date: '2026-06-07' } },
    ];
    const out = mergeImport(baseDoc(), tasks, today);
    expect(out.blocks.map((b) => b.sourceId)).toEqual(['timed']);
    expect(out.unscheduled!.map((b) => b.sourceId)).toEqual(['untimed']);
  });

  it('skips tasks whose sourceId is already present (no duplicates)', () => {
    const doc: DayDoc = {
      ...baseDoc(),
      blocks: [{ id: 'existing', label: 'old', startMin: 540, endMin: 570, colStart: 0, colSpan: 2, color: '#000', source: 'todoist', sourceId: 'timed' }],
    };
    const tasks: TodoistTask[] = [{ id: 'timed', content: 'dup', due: { date: '2026-06-07', datetime: '2026-06-07T09:00:00' } }];
    const out = mergeImport(doc, tasks, today);
    expect(out.blocks).toHaveLength(1); // unchanged
  });

  it('never mutates or removes existing blocks', () => {
    const doc = baseDoc();
    doc.blocks.push({ id: 'keep', label: 'k', startMin: 600, endMin: 630, colStart: 0, colSpan: 2, color: '#111', source: 'manual' });
    const out = mergeImport(doc, [{ id: 'n', content: 'n', due: { date: '2026-06-07' } }], today);
    expect(out).not.toBe(doc);
    expect(out.blocks).toContainEqual(doc.blocks[0]);
  });
});

describe('selectImportableTasks', () => {
  const projects: TodoistProject[] = [
    { id: 'p-work', name: 'Work' },
    { id: 'p-hab', name: 'Zvykovník' },
  ];
  const withProject = (id: string, projectId?: string): TodoistTask => ({
    id, content: id, project_id: projectId,
  });

  it('drops tasks in an excluded project (case-insensitive)', () => {
    const tasks = [withProject('a', 'p-work'), withProject('b', 'p-hab')];
    const out = selectImportableTasks(tasks, projects, ['zVYKovník']);
    expect(out.map((t) => t.id)).toEqual(['a']);
  });

  it('keeps everything when the exclude list is empty', () => {
    const tasks = [withProject('a', 'p-work'), withProject('b', 'p-hab')];
    expect(selectImportableTasks(tasks, projects, []).map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('keeps everything when no project name matches', () => {
    const tasks = [withProject('a', 'p-work'), withProject('b', 'p-hab')];
    expect(selectImportableTasks(tasks, projects, ['Nonexistent']).map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('keeps tasks that have no project_id', () => {
    const tasks = [withProject('a'), withProject('b', 'p-hab')];
    expect(selectImportableTasks(tasks, projects, ['Zvykovník']).map((t) => t.id)).toEqual(['a']);
  });

  it('ignores blank/whitespace entries in the exclude list', () => {
    const tasks = [withProject('a', 'p-work'), withProject('b', 'p-hab')];
    expect(selectImportableTasks(tasks, projects, ['  ', '']).map((t) => t.id)).toEqual(['a', 'b']);
  });
});
