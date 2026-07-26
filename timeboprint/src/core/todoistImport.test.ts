import { describe, it, expect } from 'vitest';
import { selectForImport, mapTask, mergeImport, selectImportableTasks } from './todoistImport';
import type { TodoistTask, TodoistProject } from '../integrations/todoist';
import type { DayDoc } from './model';

const task = (id: string, date?: string): TodoistTask => ({
  id,
  content: id,
  due: date ? { date } : undefined,
});

describe('selectForImport', () => {
  const today = '2026-06-07';

  it('today horizon keeps tasks due today and overdue, drops future', () => {
    const tasks = [task('over', '2026-06-01'), task('today', '2026-06-07'), task('tom', '2026-06-08')];
    expect(selectForImport(tasks, today, 'today').map((t) => t.id)).toEqual(['over', 'today']);
  });

  it('tomorrow horizon also keeps tomorrow, drops the day after', () => {
    const tasks = [
      task('over', '2026-06-01'), task('today', '2026-06-07'),
      task('tom', '2026-06-08'), task('after', '2026-06-09'),
    ];
    expect(selectForImport(tasks, today, 'tomorrow').map((t) => t.id)).toEqual(['over', 'today', 'tom']);
  });

  it('crosses a month boundary for the tomorrow cutoff', () => {
    const tasks = [task('eom', '2026-06-30'), task('som', '2026-07-01'), task('later', '2026-07-02')];
    expect(selectForImport(tasks, '2026-06-30', 'tomorrow').map((t) => t.id)).toEqual(['eom', 'som']);
  });

  it('drops tasks with no due date', () => {
    expect(selectForImport([task('nodue')], today, 'tomorrow')).toEqual([]);
  });
});

const RANGE = { startHour: 6, endHour: 23 };
const SHEET = '2026-06-07';

describe('mapTask', () => {
  it('places a timed in-range task due on the sheet day on the grid with snapped start/end', () => {
    const t: TodoistTask = {
      id: 'x1', content: 'Standup',
      due: { date: '2026-06-07', datetime: '2026-06-07T09:08:00' },
    };
    const { block, place } = mapTask(t, RANGE, SHEET);
    expect(place).toBe('grid');
    expect(block.startMin).toBe(9 * 60 + 15); // 09:08 snapped to 09:15
    expect(block.endMin).toBe(block.startMin + 15); // default duration
    expect(block.source).toBe('todoist');
    expect(block.sourceId).toBe('x1');
    expect(block.label).toBe('Standup');
  });

  it('honors duration in minutes and in hours', () => {
    const mins = mapTask(
      { id: 'm', content: 'm', due: { date: '2026-06-07', datetime: '2026-06-07T10:00:00' }, duration: { amount: 45, unit: 'minute' } },
      RANGE, SHEET,
    );
    expect(mins.block.endMin - mins.block.startMin).toBe(45);

    const hrs = mapTask(
      { id: 'h', content: 'h', due: { date: '2026-06-07', datetime: '2026-06-07T10:00:00' }, duration: { amount: 2, unit: 'hour' } },
      RANGE, SHEET,
    );
    expect(hrs.block.endMin - hrs.block.startMin).toBe(120);
  });

  it('sends a timed-but-out-of-range task to the tray', () => {
    const t: TodoistTask = {
      id: 'late', content: 'Late', due: { date: '2026-06-07', datetime: '2026-06-07T03:00:00' },
    };
    expect(mapTask(t, RANGE, SHEET).place).toBe('tray');
  });

  it('sends carry-over (timed, but due before the sheet day) to the tray', () => {
    const t: TodoistTask = {
      id: 'carry', content: 'Carry', due: { date: '2026-06-06', datetime: '2026-06-06T09:00:00' },
    };
    expect(mapTask(t, RANGE, SHEET).place).toBe('tray');
  });

  it('sends an untimed (date-only) task to the tray with a default size', () => {
    const { block, place } = mapTask({ id: 'u', content: 'U', due: { date: '2026-06-07' } }, RANGE, SHEET);
    expect(place).toBe('tray');
    expect(block.startMin).toBe(6 * 60);
    expect(block.endMin).toBe(6 * 60 + 15);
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
    const out = mergeImport(baseDoc(), tasks, today, 'today');
    expect(out.blocks.map((b) => b.sourceId)).toEqual(['timed']);
    expect(out.unscheduled!.map((b) => b.sourceId)).toEqual(['untimed']);
  });

  it('on tomorrow\'s sheet, sends carry-over to the tray and tomorrow\'s timed task to the grid', () => {
    const doc: DayDoc = { ...baseDoc(), date: '2026-06-08' };
    const tasks: TodoistTask[] = [
      { id: 'tom', content: 'Tom', due: { date: '2026-06-08', datetime: '2026-06-08T09:00:00' } },
      { id: 'leftover', content: 'Left', due: { date: '2026-06-07', datetime: '2026-06-07T09:00:00' } },
      { id: 'overdue', content: 'Over', due: { date: '2026-06-01' } },
    ];
    const out = mergeImport(doc, tasks, today, 'tomorrow');
    expect(out.blocks.map((b) => b.sourceId)).toEqual(['tom']);
    expect(out.unscheduled!.map((b) => b.sourceId)).toEqual(['leftover', 'overdue']);
  });

  it('skips tasks whose sourceId is already present (no duplicates)', () => {
    const doc: DayDoc = {
      ...baseDoc(),
      blocks: [{ id: 'existing', label: 'old', startMin: 540, endMin: 570, colStart: 0, colSpan: 2, color: '#000', source: 'todoist', sourceId: 'timed' }],
    };
    const tasks: TodoistTask[] = [{ id: 'timed', content: 'dup', due: { date: '2026-06-07', datetime: '2026-06-07T09:00:00' } }];
    const out = mergeImport(doc, tasks, today, 'today');
    expect(out.blocks).toHaveLength(1); // unchanged
  });

  it('never mutates or removes existing blocks', () => {
    const doc = baseDoc();
    doc.blocks.push({ id: 'keep', label: 'k', startMin: 600, endMin: 630, colStart: 0, colSpan: 2, color: '#111', source: 'manual' });
    const out = mergeImport(doc, [{ id: 'n', content: 'n', due: { date: '2026-06-07' } }], today, 'today');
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

  it('matches across emoji/symbol prefixes (substring, normalized)', () => {
    const emojiProjects: TodoistProject[] = [
      { id: 'p-work', name: 'Work' },
      { id: 'p-hab', name: '🔄 Zvykovník' },
    ];
    const tasks = [withProject('a', 'p-work'), withProject('b', 'p-hab')];
    const out = selectImportableTasks(tasks, emojiProjects, ['Zvykovník']);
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

  describe('assigned-to-me-only projects', () => {
    const shared: TodoistProject[] = [
      { id: 'p-work', name: 'Work' },
      { id: 'p-deleg', name: '👥 Delegované úkoly' },
    ];
    const assigned = (id: string, projectId: string, uid: string | null): TodoistTask =>
      ({ id, content: id, project_id: projectId, responsible_uid: uid });

    it('keeps only tasks assigned to me in an assigned-only project', () => {
      const tasks = [
        assigned('mine', 'p-deleg', 'me'),
        assigned('theirs', 'p-deleg', 'other'),
        assigned('unassigned', 'p-deleg', null),
        assigned('elsewhere', 'p-work', 'other'), // other project: untouched
      ];
      const out = selectImportableTasks(tasks, shared, [], ['Delegované úkoly'], 'me');
      expect(out.map((t) => t.id)).toEqual(['mine', 'elsewhere']);
    });

    it('skips the assignee filter when my user id is unknown', () => {
      const tasks = [assigned('mine', 'p-deleg', 'me'), assigned('theirs', 'p-deleg', 'other')];
      const out = selectImportableTasks(tasks, shared, [], ['Delegované úkoly'], undefined);
      expect(out.map((t) => t.id)).toEqual(['mine', 'theirs']);
    });

    it('falls back to assignee_id when responsible_uid is absent', () => {
      const tasks: TodoistTask[] = [
        { id: 'mine', content: 'mine', project_id: 'p-deleg', assignee_id: 'me' },
        { id: 'theirs', content: 'theirs', project_id: 'p-deleg', assignee_id: 'other' },
      ];
      const out = selectImportableTasks(tasks, shared, [], ['Delegované úkoly'], 'me');
      expect(out.map((t) => t.id)).toEqual(['mine']);
    });
  });
});
