import { nanoid } from 'nanoid';
import { snapMinutes } from './time';
import type { Block, DayDoc } from './model';
import type { TodoistTask, TodoistProject } from '../integrations/todoist';
import { TASK_PALETTE } from '../constants';

const normalizeName = (s: string) => s.trim().toLowerCase();

/**
 * Drop tasks belonging to an excluded project. Tasks carry only a `project_id`,
 * so excluded project *names* are resolved to ids via the projects list, matched
 * exactly but case-insensitively (and trimmed). Tasks with no project_id, an empty
 * exclude list, or no matching project are all kept.
 */
export function selectImportableTasks(
  tasks: TodoistTask[],
  projects: TodoistProject[],
  excludedNames: string[],
): TodoistTask[] {
  const excluded = new Set(excludedNames.map(normalizeName).filter(Boolean));
  if (excluded.size === 0) return tasks;
  const excludedIds = new Set(
    projects.filter((p) => excluded.has(normalizeName(p.name))).map((p) => p.id),
  );
  if (excludedIds.size === 0) return tasks;
  return tasks.filter((t) => !t.project_id || !excludedIds.has(t.project_id));
}

/**
 * Keep a task when its due date equals plannerDate, or — only when plannerDate is
 * today — when its due date is before today (overdue). Tasks with no due date are dropped.
 * Dates are compared as YYYY-MM-DD strings (lexical compare is correct for that format).
 */
export function selectForDay(
  tasks: TodoistTask[],
  plannerDate: string,
  today: string,
): TodoistTask[] {
  return tasks.filter((t) => {
    const due = t.due?.date;
    if (!due) return false;
    if (due === plannerDate) return true;
    if (plannerDate === today && due < today) return true; // overdue, on today's page
    return false;
  });
}

export interface HourRange {
  startHour: number;
  endHour: number;
}

const DEFAULT_DURATION_MIN = 30;

function durationMin(task: TodoistTask): number {
  if (!task.duration) return DEFAULT_DURATION_MIN;
  const raw = task.duration.unit === 'hour' ? task.duration.amount * 60 : task.duration.amount;
  return snapMinutes(raw) || DEFAULT_DURATION_MIN;
}

/**
 * Map one selected task to a Block plus its placement.
 * Timed (`due.datetime`) tasks whose local start falls inside the planner hour
 * range go on the grid; everything else goes to the tray. The placeholder color
 * is replaced by the store's recolor pass once a block is on the grid.
 */
export function mapTask(task: TodoistTask, range: HourRange): { block: Block; place: 'grid' | 'tray' } {
  const base: Omit<Block, 'startMin' | 'endMin'> = {
    id: nanoid(),
    label: task.content,
    source: 'todoist',
    sourceId: task.id,
    color: TASK_PALETTE[0],
    colStart: 0,
    colSpan: 2,
  };

  const rangeStart = range.startHour * 60;
  const rangeEnd = (range.endHour + 1) * 60; // exclusive upper bound

  if (task.due?.datetime) {
    const d = new Date(task.due.datetime); // parsed in the browser's local timezone
    const startMin = snapMinutes(d.getHours() * 60 + d.getMinutes());
    if (startMin >= rangeStart && startMin < rangeEnd) {
      return { block: { ...base, startMin, endMin: startMin + durationMin(task) }, place: 'grid' };
    }
  }

  // Untimed, or timed-but-out-of-range: tray, sized for when it is later dragged out.
  return { block: { ...base, startMin: rangeStart, endMin: rangeStart + DEFAULT_DURATION_MIN }, place: 'tray' };
}

/**
 * Select the day's tasks, map each, and append the ones not already present
 * (deduplicated by sourceId across both blocks and the tray). Pure: returns a new
 * DayDoc and never mutates or removes existing entries.
 */
export function mergeImport(doc: DayDoc, tasks: TodoistTask[], today: string): DayDoc {
  const existingIds = new Set<string>();
  for (const b of doc.blocks) if (b.sourceId) existingIds.add(b.sourceId);
  for (const b of doc.unscheduled ?? []) if (b.sourceId) existingIds.add(b.sourceId);

  const selected = selectForDay(tasks, doc.date, today);
  const blocks = [...doc.blocks];
  const unscheduled = [...(doc.unscheduled ?? [])];

  for (const task of selected) {
    if (existingIds.has(task.id)) continue;
    existingIds.add(task.id);
    const { block, place } = mapTask(task, { startHour: doc.startHour, endHour: doc.endHour });
    if (place === 'grid') blocks.push(block);
    else unscheduled.push(block);
  }

  return { ...doc, blocks, unscheduled };
}
