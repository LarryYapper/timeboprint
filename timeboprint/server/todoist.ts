import {
  clamp,
  MIN_BLOCK,
  normalizeName,
  resolveTimeZone,
  snapMinutes,
  toRfc3339InZone,
  toWholeMinutes,
  zonedParts,
} from '../shared/date.ts';
import type {
  NormalizedTodoistTask,
  Settings,
  TodoistProjectDTO,
  TodoistProjectRule,
  TodoistSyncResponse,
} from '../shared/types.ts';

const API_BASE = 'https://api.todoist.com/api/v1';

export class TodoistError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'TodoistError';
    this.status = status;
  }
}

const TODOIST_COLOR_HEX: Record<string, string> = {
  berry_red: '#b8255f',
  red: '#db4035',
  orange: '#ff9933',
  yellow: '#fad000',
  olive_green: '#afb83b',
  lime_green: '#7ecc49',
  green: '#299438',
  mint_green: '#6accbc',
  teal: '#158fad',
  sky_blue: '#14aaf5',
  light_blue: '#96c3eb',
  blue: '#4073ff',
  grape: '#884dff',
  violet: '#af38eb',
  lavender: '#eb96eb',
  magenta: '#e05194',
  salmon: '#ff8d85',
  charcoal: '#808080',
  grey: '#b8b8b8',
  taupe: '#ccac93',
};

export function resolveTodoistColor(colorName?: string): string {
  if (!colorName) return '#71717a';
  if (colorName.startsWith('#')) return colorName;
  return TODOIST_COLOR_HEX[colorName] ?? '#71717a';
}

export interface RawTodoistDue {
  date?: string;
  datetime?: string;
  is_recurring?: boolean;
  string?: string;
  timezone?: string | null;
}

export interface RawTodoistTask {
  id: string;
  content: string;
  project_id?: string;
  priority?: number; // API: 4 = P1, 3 = P2, 2 = P3, 1 = P4
  due?: RawTodoistDue | null;
  duration?: { amount: number; unit: 'minute' | 'hour' | 'day' } | null;
  responsible_uid?: string | number | null;
  assignee_id?: string | number | null;
}

export interface RawTodoistProject {
  id: string;
  name: string;
  color?: string;
  is_inbox_project?: boolean;
}

interface Page<T> {
  results: T[];
  next_cursor: string | null;
}

async function todoistFetchJson<T>(token: string, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new TodoistError('Could not reach Todoist. Check your internet connection.', 503);
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new TodoistError('Todoist rejected the API token. Check it in Settings.', res.status);
    }
    let detail = `Todoist request failed (HTTP ${res.status}).`;
    try {
      const text = await res.text();
      if (text && text.length < 200) detail = `Todoist error (${res.status}): ${text}`;
    } catch {
      // ignore body parse
    }
    throw new TodoistError(detail, res.status);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

async function fetchAllPages<T>(token: string, baseUrl: string): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  do {
    const url: string = cursor ? `${baseUrl}?cursor=${encodeURIComponent(cursor)}` : baseUrl;
    const page: Page<T> = await todoistFetchJson<Page<T>>(token, url);
    if (!page || !Array.isArray(page.results)) {
      throw new TodoistError('Todoist returned an unexpected response shape.', 502);
    }
    all.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);
  return all;
}

export function parseTodoistDue(
  due: RawTodoistDue | null | undefined,
  timeZone?: string,
): { dueDate: string | null; dueTimeMin: number | null; hasTime: boolean; isRecurring: boolean; dueString?: string } {
  if (!due) {
    return { dueDate: null, dueTimeMin: null, hasTime: false, isRecurring: false };
  }
  const tz = resolveTimeZone(timeZone);
  const isRecurring = Boolean(due.is_recurring);
  const dueString = due.string;

  const rawDt = due.datetime || (due.date && due.date.includes('T') ? due.date : null);
  if (rawDt) {
    const hasExplicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawDt);
    if (hasExplicitOffset) {
      const d = new Date(rawDt);
      if (!Number.isNaN(d.getTime())) {
        const p = zonedParts(d, tz);
        return { dueDate: p.dateISO, dueTimeMin: p.minutesFromMidnight, hasTime: true, isRecurring, dueString };
      }
    }
    const m = rawDt.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
    if (m) {
      const hh = Number(m[2]);
      const mm = Number(m[3]);
      return {
        dueDate: m[1],
        dueTimeMin: clamp(hh * 60 + mm, 0, 1439),
        hasTime: true,
        isRecurring,
        dueString,
      };
    }
  }

  if (due.date && /^\d{4}-\d{2}-\d{2}/.test(due.date)) {
    return {
      dueDate: due.date.slice(0, 10),
      dueTimeMin: null,
      hasTime: false,
      isRecurring,
      dueString,
    };
  }

  return { dueDate: null, dueTimeMin: null, hasTime: false, isRecurring, dueString };
}

export function parseTodoistDuration(duration: RawTodoistTask['duration']): number | null {
  if (!duration || typeof duration.amount !== 'number' || duration.amount <= 0) return null;
  const mult = duration.unit === 'hour' ? 60 : duration.unit === 'day' ? 1440 : 1;
  const mins = duration.amount * mult;
  return Math.max(MIN_BLOCK, snapMinutes(mins));
}

/**
 * Todoist durations are whole minutes. Half-quarter blocks (7.5, 22.5 …) round to the
 * nearest minute (8, 23 …); reading them back snaps to the same half-quarter.
 */
export function todoistDuration(durationMin: number): number {
  return Math.max(1, toWholeMinutes(Math.max(MIN_BLOCK, snapMinutes(durationMin))));
}

export function toUiPriority(apiPriority?: number): 1 | 2 | 3 | 4 {
  const clamped = clamp(Math.trunc(apiPriority ?? 1), 1, 4);
  return (5 - clamped) as 1 | 2 | 3 | 4;
}

export function toApiPriority(uiPriority?: 1 | 2 | 3 | 4): number {
  const clamped = clamp(Math.trunc(uiPriority ?? 4), 1, 4);
  return 5 - clamped;
}

export function normalizeTodoistTask(
  raw: RawTodoistTask,
  projectMap: Map<string, TodoistProjectDTO>,
  timeZone?: string,
): NormalizedTodoistTask {
  const proj = raw.project_id ? projectMap.get(raw.project_id) : undefined;
  const due = parseTodoistDue(raw.due, timeZone);
  const rawAssignee = raw.responsible_uid ?? raw.assignee_id;
  const assigneeStr = rawAssignee != null ? String(rawAssignee).trim() : '';
  const assigneeId = assigneeStr.length > 0 ? assigneeStr : null;
  return {
    id: String(raw.id),
    content: raw.content,
    projectId: raw.project_id ? String(raw.project_id) : '',
    projectName: proj?.name ?? 'Inbox',
    projectColor: proj?.color ?? '#71717a',
    priority: toUiPriority(raw.priority),
    dueDate: due.dueDate,
    dueTimeMin: due.dueTimeMin,
    hasTime: due.hasTime,
    durationMin: parseTodoistDuration(raw.duration),
    isRecurring: due.isRecurring,
    ...(due.dueString ? { dueString: due.dueString } : {}),
    assigneeId,
  };
}

export async function fetchTodoistUserId(token: string): Promise<string | null> {
  const auth = { Authorization: `Bearer ${token}` };
  try {
    const res = await fetch(`${API_BASE}/user`, { headers: auth });
    if (res.ok) {
      const d = (await res.json()) as { id?: string | number; user?: { id?: string | number } };
      const id = d.id ?? d.user?.id;
      if (id != null) return String(id);
    }
  } catch {
    // fall through
  }
  try {
    const res = await fetch(`${API_BASE}/sync`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `sync_token=*&resource_types=${encodeURIComponent('["user"]')}`,
    });
    if (res.ok) {
      const d = (await res.json()) as { user?: { id?: string | number } };
      if (d.user?.id != null) return String(d.user.id);
    }
  } catch {
    // ignore
  }
  return null;
}

export function resolveProjectRule(project: TodoistProjectDTO, settings: Settings): TodoistProjectRule {
  const explicit = settings.todoistProjectRules?.[project.id];
  if (explicit) return explicit;
  const pNorm = normalizeName(project.name);
  const excluded = (settings.legacyExcludedProjectNames ?? []).map(normalizeName).filter(Boolean);
  if (excluded.some((e) => pNorm.includes(e))) return 'excluded';
  const assignedOnly = (settings.legacyAssignedOnlyProjectNames ?? []).map(normalizeName).filter(Boolean);
  if (assignedOnly.some((a) => pNorm.includes(a))) return 'assigned_only';
  return 'all';
}

export async function syncTodoist(
  token: string,
  opts: { timeZone?: string; settings: Settings; cachedUserId?: string | null },
): Promise<TodoistSyncResponse> {
  const [rawTasks, rawProjects, fetchedUid] = await Promise.all([
    fetchAllPages<RawTodoistTask>(token, `${API_BASE}/tasks`),
    fetchAllPages<RawTodoistProject>(token, `${API_BASE}/projects`),
    fetchTodoistUserId(token),
  ]);

  const detectedUserId = fetchedUid ?? opts.cachedUserId ?? null;
  const effectiveUserId = opts.settings.todoistUserId?.trim() || detectedUserId || null;

  const projects: TodoistProjectDTO[] = rawProjects.map((p) => ({
    id: String(p.id),
    name: p.name,
    color: resolveTodoistColor(p.color),
    ...(p.is_inbox_project ? { isInboxProject: true } : {}),
  }));
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const ruleByProject = new Map<string, TodoistProjectRule>();
  let usesAssignedOnly = false;
  for (const p of projects) {
    const rule = resolveProjectRule(p, opts.settings);
    ruleByProject.set(p.id, rule);
    if (rule === 'assigned_only') usesAssignedOnly = true;
  }

  const warnings: string[] = [];
  if (usesAssignedOnly && !effectiveUserId) {
    warnings.push('Could not auto-detect your Todoist user ID for "Assigned to me" shared project filtering. Set your Todoist User ID in Settings.');
  }

  const tasks: NormalizedTodoistTask[] = [];
  for (const raw of rawTasks) {
    const norm = normalizeTodoistTask(raw, projectMap, opts.timeZone);
    const rule = ruleByProject.get(norm.projectId) ?? 'all';
    if (rule === 'excluded') continue;
    // Never show tasks explicitly assigned to someone else in any shared project
    if (effectiveUserId != null && norm.assigneeId != null && norm.assigneeId !== effectiveUserId) {
      continue;
    }
    if (rule === 'assigned_only') {
      if (!effectiveUserId || norm.assigneeId !== effectiveUserId) continue;
    }
    tasks.push(norm);
  }

  return { tasks, projects, detectedUserId, warnings };
}

export async function createTaskInTodoist(
  token: string,
  input: {
    content: string;
    projectId?: string;
    priority?: 1 | 2 | 3 | 4;
    date: string;
    startMin: number;
    durationMin: number;
    timeZone?: string;
    projects?: TodoistProjectDTO[];
  },
): Promise<NormalizedTodoistTask> {
  const tz = resolveTimeZone(input.timeZone);
  const body: Record<string, unknown> = {
    content: input.content,
    due_datetime: toRfc3339InZone(input.date, input.startMin, tz),
    duration: todoistDuration(input.durationMin),
    duration_unit: 'minute',
  };
  if (input.projectId) body.project_id = input.projectId;
  if (input.priority != null) body.priority = toApiPriority(input.priority);

  const created = await todoistFetchJson<RawTodoistTask>(token, `${API_BASE}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const projectMap = new Map((input.projects ?? []).map((p) => [p.id, p]));
  return normalizeTodoistTask(created, projectMap, tz);
}

export interface ScheduleUpdateInput {
  action: 'schedule' | 'unschedule' | 'defer' | 'clear_due';
  date?: string;
  startMin?: number;
  durationMin?: number;
  isRecurring?: boolean;
  timeZone?: string;
}

export async function updateTaskScheduleInTodoist(
  token: string,
  taskId: string,
  input: ScheduleUpdateInput,
): Promise<{ skippedRecurrence?: boolean }> {
  const tz = resolveTimeZone(input.timeZone);

  if (input.isRecurring) {
    if (input.action === 'schedule' && input.durationMin != null) {
      await todoistFetchJson<unknown>(token, `${API_BASE}/tasks/${encodeURIComponent(taskId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          duration: todoistDuration(input.durationMin),
          duration_unit: 'minute',
        }),
      });
    }
    return { skippedRecurrence: true };
  }

  let body: Record<string, unknown>;
  if (input.action === 'clear_due') {
    body = { due_string: 'no date' };
  } else if (input.action === 'schedule') {
    body = {
      due_datetime: toRfc3339InZone(input.date!, input.startMin ?? 540, tz),
      duration: todoistDuration(input.durationMin ?? 15),
      duration_unit: 'minute',
    };
  } else {
    // 'unschedule' keeps due_date = today (strips due_datetime time); 'defer' sets due_date = targetDate
    body = { due_date: input.date };
  }

  await todoistFetchJson<unknown>(token, `${API_BASE}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {};
}

export async function closeTaskInTodoist(token: string, taskId: string): Promise<void> {
  await todoistFetchJson<void>(token, `${API_BASE}/tasks/${encodeURIComponent(taskId)}/close`, {
    method: 'POST',
  });
}

export async function deleteTaskInTodoist(token: string, taskId: string): Promise<void> {
  await todoistFetchJson<void>(token, `${API_BASE}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}
