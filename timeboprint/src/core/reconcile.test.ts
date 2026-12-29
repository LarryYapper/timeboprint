import { describe, it, expect } from 'vitest';
import type { CalendarTimedEventDTO, DayDoc, NormalizedTodoistTask } from '../../shared/types.ts';
import {
  findNextFreeSlot,
  groupSidebarTasks,
  reconcileCalendarBlocks,
  reconcileTodoistDay,
} from './reconcile';

const baseDoc = (date = '2026-06-07'): DayDoc => ({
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
  durationMin: null,
  isRecurring: false,
  assigneeId: null,
  ...part,
});

describe('reconcileCalendarBlocks', () => {
  it('clips events starting before startHour and honors per-day hiddenCalendarEventIds', () => {
    const events: CalendarTimedEventDTO[] = [
      { id: 'cal:w:1', calendarId: 'w', calendarName: 'Work', summary: 'Early Call', startMin: 5 * 60 + 30, endMin: 7 * 60 },
      { id: 'cal:w:2', calendarId: 'w', calendarName: 'Work', summary: 'Hidden', startMin: 9 * 60, endMin: 10 * 60 },
    ];
    const doc = { ...baseDoc(), hiddenCalendarEventIds: ['cal:w:2'] };
    const out = reconcileCalendarBlocks(doc, events);
    expect(out.blocks).toHaveLength(1);
    expect(out.blocks[0]).toMatchObject({
      id: 'cal:w:1',
      startMin: 6 * 60,
      endMin: 7 * 60,
      source: 'calendar',
    });
  });
});

describe('reconcileTodoistDay', () => {
  it('auto-places new timed tasks, removes deleted/completed/rescheduled tasks, and protects pending local edits', () => {
    const doc: DayDoc = {
      ...baseDoc('2026-06-07'),
      blocks: [
        { id: 'td:completed', label: 'Done', startMin: 540, endMin: 555, color: '#f00', source: 'todoist', sourceId: 'completed' },
        { id: 'td:movedLater', label: 'Deferred', startMin: 600, endMin: 615, color: '#f00', source: 'todoist', sourceId: 'movedLater' },
        { id: 'td:pending', label: 'Dragging', startMin: 720, endMin: 780, color: '#0f0', source: 'todoist', sourceId: 'pending' },
      ],
    };

    const tasks: NormalizedTodoistTask[] = [
      mkTask({ id: 'movedLater', dueDate: '2026-06-08', hasTime: true, dueTimeMin: 600 }),
      mkTask({ id: 'pending', dueDate: '2026-06-07', hasTime: true, dueTimeMin: 480, durationMin: 15 }),
      mkTask({ id: 'newTimed', content: 'Standup', dueDate: '2026-06-07', hasTime: true, dueTimeMin: 9 * 60, durationMin: 30 }),
    ];

    const out = reconcileTodoistDay(doc, tasks, { pendingSourceIds: new Set(['pending']) });
    expect(out.blocks.map((b) => b.sourceId)).toEqual(['pending', 'newTimed']);
    // Pending block keeps its local startMin/endMin instead of reverting to 08:00
    expect(out.blocks[0].startMin).toBe(720);
    expect(out.blocks[0].endMin).toBe(780);
    // Newly discovered timed task gets placed with its duration
    expect(out.blocks[1]).toMatchObject({ sourceId: 'newTimed', startMin: 540, endMin: 570 });
  });

  it('preserves locally completed Todoist blocks on the sheet across subsequent syncs', () => {
    const doc: DayDoc = {
      ...baseDoc('2026-06-07'),
      blocks: [
        { id: 'td:done1', label: 'Finished task', startMin: 540, endMin: 570, color: '#f00', source: 'todoist', sourceId: 'done1', completed: true },
      ],
    };
    const out = reconcileTodoistDay(doc, [], { pendingSourceIds: new Set() });
    expect(out.blocks).toHaveLength(1);
    expect(out.blocks[0]).toMatchObject({ sourceId: 'done1', completed: true, startMin: 540, endMin: 570 });
  });
});

describe('groupSidebarTasks', () => {
  it('groups Overdue vs Today on today sheet, and Tomorrow vs Carry-Over on tomorrow sheet', () => {
    const today = '2026-06-07';
    const tomorrow = '2026-06-08';
    const tasks = [
      mkTask({ id: 'over', dueDate: '2026-06-05', priority: 2 }),
      mkTask({ id: 'tod1', dueDate: '2026-06-07', priority: 1 }),
      mkTask({ id: 'tom1', dueDate: '2026-06-08', priority: 3 }),
      mkTask({ id: 'hid', dueDate: '2026-06-07' }),
    ];

    const todayGroups = groupSidebarTasks({ ...baseDoc(today), hiddenTodoistIds: ['hid'] }, tasks, today);
    expect(todayGroups.mode).toBe('today');
    expect(todayGroups.overdue.map((t) => t.id)).toEqual(['over']);
    expect(todayGroups.primary.map((t) => t.id)).toEqual(['tod1']);
    expect(todayGroups.hidden.map((t) => t.id)).toEqual(['hid']);

    const tomGroups = groupSidebarTasks(baseDoc(tomorrow), tasks, today);
    expect(tomGroups.mode).toBe('tomorrow');
    expect(tomGroups.primary.map((t) => t.id)).toEqual(['tom1']);
    // Per-day hidden list on today does not hide the task on tomorrow's sheet
    expect(tomGroups.carryOver.map((t) => t.id)).toEqual(['tod1', 'over', 'hid']);
  });
});

describe('findNextFreeSlot', () => {
  it('finds the first gap not overlapping any block', () => {
    const doc: DayDoc = {
      ...baseDoc(),
      blocks: [
        { id: 'b1', label: 'A', startMin: 6 * 60, endMin: 7 * 60, color: '#000', source: 'skeleton' },
      ],
    };
    expect(findNextFreeSlot(doc, 30, 6 * 60)).toBe(7 * 60);
  });
});
