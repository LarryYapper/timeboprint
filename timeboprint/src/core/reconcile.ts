import { addDaysISO, clamp, MIN_BLOCK, snapMinutes } from '../../shared/date.ts';
import type {
  Block,
  CalendarTimedEventDTO,
  DayDoc,
  NormalizedTodoistTask,
} from '../../shared/types.ts';
import { TASK_PALETTE } from '../constants';

export function reconcileCalendarBlocks(doc: DayDoc, events: CalendarTimedEventDTO[]): DayDoc {
  const rangeStart = doc.startHour * 60;
  const rangeEnd = (doc.endHour + 1) * 60;
  const hidden = new Set(doc.hiddenCalendarEventIds ?? []);

  const kept = doc.blocks.filter((b) => b.source !== 'calendar');
  const nextCalBlocks: Block[] = [];

  for (const ev of events) {
    if (hidden.has(ev.id)) continue;
    if (ev.endMin <= rangeStart || ev.startMin >= rangeEnd) continue;
    const clippedStart = clamp(snapMinutes(Math.max(ev.startMin, rangeStart)), rangeStart, rangeEnd - MIN_BLOCK);
    const clippedEnd = clamp(
      Math.max(clippedStart + MIN_BLOCK, snapMinutes(Math.min(ev.endMin, rangeEnd))),
      clippedStart + MIN_BLOCK,
      rangeEnd,
    );
    nextCalBlocks.push({
      id: ev.id,
      label: ev.summary,
      startMin: clippedStart,
      endMin: clippedEnd,
      color: ev.color || '#18181b',
      source: 'calendar',
      sourceId: ev.id,
      calendarId: ev.calendarId,
      calendarName: ev.calendarName,
    });
  }

  return { ...doc, blocks: [...kept, ...nextCalBlocks] };
}

export function reconcileTodoistDay(
  doc: DayDoc,
  tasks: NormalizedTodoistTask[],
  opts: { pendingSourceIds: ReadonlySet<string> },
): DayDoc {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const hidden = new Set(doc.hiddenTodoistIds ?? []);
  const rangeStart = doc.startHour * 60;
  const rangeEnd = (doc.endHour + 1) * 60;

  const nextBlocks: Block[] = [];
  const presentSourceIds = new Set<string>();

  for (const b of doc.blocks) {
    if (b.source !== 'todoist') {
      nextBlocks.push(b);
      continue;
    }
    if (!b.sourceId) continue;
    if (b.completed) {
      // Completed Todoist tasks stay on the sheet as a visual record of finished work.
      presentSourceIds.add(b.sourceId);
      nextBlocks.push(b);
      continue;
    }
    const task = byId.get(b.sourceId);
    if (!task) continue; // completed, deleted, or excluded in Todoist
    if (hidden.has(b.sourceId)) continue;

    const isPending = opts.pendingSourceIds.has(b.sourceId);
    if (!isPending && task.dueDate && task.dueDate > doc.date) {
      continue; // moved to a later date remotely
    }

    let startMin = b.startMin;
    let endMin = b.endMin;
    if (!isPending && !task.isRecurring && task.hasTime && task.dueDate === doc.date && task.dueTimeMin != null) {
      const snappedStart = snapMinutes(task.dueTimeMin);
      if (snappedStart >= rangeStart && snappedStart < rangeEnd) {
        const dur = task.durationMin ?? Math.max(MIN_BLOCK, b.endMin - b.startMin);
        startMin = clamp(snappedStart, rangeStart, rangeEnd - MIN_BLOCK);
        endMin = clamp(startMin + dur, startMin + MIN_BLOCK, rangeEnd);
      }
    }

    presentSourceIds.add(b.sourceId);
    nextBlocks.push({
      ...b,
      label: task.content,
      startMin,
      endMin,
      isRecurring: task.isRecurring,
      priority: task.priority,
      projectId: task.projectId,
      projectName: task.projectName,
      projectColor: task.projectColor,
    });
  }

  // Auto-place newly fetched timed tasks that belong to this sheet's date and hour range.
  for (const task of tasks) {
    if (presentSourceIds.has(task.id)) continue;
    if (hidden.has(task.id)) continue;
    if (opts.pendingSourceIds.has(task.id)) continue;
    if (!task.hasTime || task.dueDate !== doc.date || task.dueTimeMin == null) continue;

    const snappedStart = snapMinutes(task.dueTimeMin);
    if (snappedStart < rangeStart || snappedStart >= rangeEnd) continue;

    const dur = task.durationMin ?? 15;
    const startMin = clamp(snappedStart, rangeStart, rangeEnd - MIN_BLOCK);
    const endMin = clamp(startMin + dur, startMin + MIN_BLOCK, rangeEnd);

    presentSourceIds.add(task.id);
    nextBlocks.push({
      id: `td:${task.id}`,
      label: task.content,
      startMin,
      endMin,
      color: TASK_PALETTE[0],
      source: 'todoist',
      sourceId: task.id,
      isRecurring: task.isRecurring,
      priority: task.priority,
      projectId: task.projectId,
      projectName: task.projectName,
      projectColor: task.projectColor,
    });
  }

  return { ...doc, blocks: nextBlocks };
}

export interface SidebarGroups {
  mode: 'today' | 'tomorrow' | 'date';
  overdue: NormalizedTodoistTask[];
  primary: NormalizedTodoistTask[];
  carryOver: NormalizedTodoistTask[];
  scheduled: Array<{ task: NormalizedTodoistTask; block: Block }>;
  hidden: NormalizedTodoistTask[];
}

function sortTasks(tasks: NormalizedTodoistTask[]): NormalizedTodoistTask[] {
  return [...tasks].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const at = a.dueTimeMin ?? 9999;
    const bt = b.dueTimeMin ?? 9999;
    if (at !== bt) return at - bt;
    return a.content.localeCompare(b.content);
  });
}

export function groupSidebarTasks(
  doc: DayDoc,
  tasks: NormalizedTodoistTask[],
  today: string,
): SidebarGroups {
  const tomorrow = addDaysISO(today, 1);
  const mode: SidebarGroups['mode'] =
    doc.date === today ? 'today' : doc.date === tomorrow ? 'tomorrow' : 'date';

  const blockByTaskId = new Map<string, Block>();
  for (const b of doc.blocks) {
    if (b.source === 'todoist' && b.sourceId && !b.completed) blockByTaskId.set(b.sourceId, b);
  }
  const hiddenSet = new Set(doc.hiddenTodoistIds ?? []);

  const overdue: NormalizedTodoistTask[] = [];
  const primary: NormalizedTodoistTask[] = [];
  const carryOver: NormalizedTodoistTask[] = [];
  const scheduled: Array<{ task: NormalizedTodoistTask; block: Block }> = [];
  const hidden: NormalizedTodoistTask[] = [];

  for (const t of tasks) {
    const placedBlock = blockByTaskId.get(t.id);
    if (placedBlock) {
      scheduled.push({ task: t, block: placedBlock });
      continue;
    }

    const inScopeForDay =
      mode === 'today'
        ? t.dueDate != null && t.dueDate <= today
        : mode === 'tomorrow'
          ? t.dueDate != null && t.dueDate <= tomorrow
          : t.dueDate === doc.date;

    if (!inScopeForDay) continue;

    if (hiddenSet.has(t.id)) {
      hidden.push(t);
      continue;
    }

    if (mode === 'today') {
      if (t.dueDate! < today) overdue.push(t);
      else primary.push(t);
    } else if (mode === 'tomorrow') {
      if (t.dueDate === tomorrow) primary.push(t);
      else carryOver.push(t);
    } else {
      primary.push(t);
    }
  }

  scheduled.sort((a, b) => a.block.startMin - b.block.startMin || a.task.content.localeCompare(b.task.content));

  return {
    mode,
    overdue: sortTasks(overdue),
    primary: sortTasks(primary),
    carryOver: sortTasks(carryOver),
    scheduled,
    hidden: sortTasks(hidden),
  };
}

/** Find the earliest free 15-min slot on the open sheet for quick-placing a task. */
export function findNextFreeSlot(doc: DayDoc, durationMin: number, preferredMin?: number): number {
  const dayStart = doc.startHour * 60;
  const dayEnd = (doc.endHour + 1) * 60;
  const dur = clamp(snapMinutes(durationMin), 15, dayEnd - dayStart);
  const startSearch = clamp(snapMinutes(preferredMin ?? dayStart), dayStart, dayEnd - dur);

  const nonRoutineBlocks = doc.blocks.filter((b) => b.source !== 'skeleton');
  const fitsAt = (candidate: number, blocks: Block[]) =>
    !blocks.some((b) => candidate < b.endMin && b.startMin < candidate + dur);

  for (let m = startSearch; m <= dayEnd - dur; m += 15) {
    if (fitsAt(m, doc.blocks)) return m;
  }
  for (let m = dayStart; m < startSearch; m += 15) {
    if (fitsAt(m, doc.blocks)) return m;
  }
  for (let m = startSearch; m <= dayEnd - dur; m += 15) {
    if (fitsAt(m, nonRoutineBlocks)) return m;
  }
  return startSearch;
}
