import { nanoid } from 'nanoid';
import { snapMinutes } from './time';
import type { Block, DayDoc } from './model';
import type { TodoistTask, TodoistProject } from '../integrations/todoist';
import { TASK_PALETTE } from '../constants';

// Normalize a project/exclude name to letters+numbers only (lowercased), so emoji,
// symbols, and punctuation don't defeat matching: "🔄 Zvykovník" -> "zvykovník".
const normalizeName = (s: string) =>
  s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');

/**
 * Drop tasks belonging to an excluded project. Tasks carry only a `project_id`, so
 * excluded project *names* are resolved to ids via the projects list. Matching is
 * normalized (emoji/symbol/punctuation-insensitive, lowercased) and by substring, so
 * "Zvykovník" excludes "🔄 Zvykovník". Tasks with no project_id, an empty exclude list,
 * or no matching project are all kept.
 */
export function selectImportableTasks(
  tasks: TodoistTask[],
  projects: TodoistProject[],
  excludedNames: string[],
): TodoistTask[] {
  const entries = excludedNames.map(normalizeName).filter(Boolean);
  if (entries.length === 0) return tasks;
  const excludedIds = new Set(
    projects
      .filter((p) => {
        const name = normalizeName(p.name);
        return entries.some((e) => name.includes(e));
      })
      .map((p) => p.id),
  );
  if (excludedIds.size === 0) return tasks;
  return tasks.filter((t) => !t.project_id || !excludedIds.has(t.project_id));
}

export type ImportHorizon = 'today' | 'tomorrow';

/** Add `delta` days to a YYYY-MM-DD string using local date components. */
export function addDaysISO(date: string, delta: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

/**
 * Keep a task when its due date is on or before the horizon cutoff, measured from
 * the real `today`: `today` (Today mode) or `today + 1` (Tomorrow mode). Overdue is
 * always included (due < today ≤ cutoff). Tasks with no due date are dropped.
 * Dates compare as YYYY-MM-DD strings (lexical compare is correct for that format).
 */
export function selectForImport(
  tasks: TodoistTask[],
  today: string,
  horizon: ImportHorizon,
): TodoistTask[] {
  const cutoff = horizon === 'tomorrow' ? addDaysISO(today, 1) : today;
  return tasks.filter((t) => {
    const due = t.due?.date;
    return !!due && due <= cutoff;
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
 * A task lands on the grid only when it is timed (`due.datetime`), its local start
 * falls inside the planner hour range, AND it is due on `sheetDate` (the open day).
 * Everything else — untimed, out-of-range, or carry-over from an earlier day — goes
 * to the tray. The placeholder color is replaced by the store's recolor pass once a
 * block is on the grid.
 */
export function mapTask(task: TodoistTask, range: HourRange, sheetDate: string): { block: Block; place: 'grid' | 'tray' } {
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

  if (task.due?.datetime && task.due.date === sheetDate) {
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
export function mergeImport(doc: DayDoc, tasks: TodoistTask[], today: string, horizon: ImportHorizon): DayDoc {
  const existingIds = new Set<string>();
  for (const b of doc.blocks) if (b.sourceId) existingIds.add(b.sourceId);
  for (const b of doc.unscheduled ?? []) if (b.sourceId) existingIds.add(b.sourceId);

  const selected = selectForImport(tasks, today, horizon);
  const blocks = [...doc.blocks];
  const unscheduled = [...(doc.unscheduled ?? [])];

  for (const task of selected) {
    if (existingIds.has(task.id)) continue;
    existingIds.add(task.id);
    const { block, place } = mapTask(task, { startHour: doc.startHour, endHour: doc.endHour }, doc.date);
    if (place === 'grid') blocks.push(block);
    else unscheduled.push(block);
  }

  return { ...doc, blocks, unscheduled };
}
