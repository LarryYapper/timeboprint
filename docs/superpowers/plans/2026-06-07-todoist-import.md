# Todoist Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-pull a day's Todoist tasks into the planner — timed tasks land on the grid, the rest in a screen-only tray the user drags onto the grid — so they print with their barcodes.

**Architecture:** One impure unit (`integrations/todoist.ts`) calls the Todoist REST API directly from the browser with a personal token. A pure module (`core/todoistImport.ts`) selects the day's tasks and maps them to blocks. The Zustand store auto-runs the import on first open of a day (guarded by a persisted timestamp), exposes `importing`/`importError` state, and a `scheduleFromTray` action. UI adds a token field (Settings), an importing/error indicator (Toolbar), and a draggable `Tray`.

**Tech Stack:** TypeScript, React, Zustand, Vitest + Testing Library, nanoid. Existing helpers: `snapMinutes`/`clamp`/`COLS` (`core/time.ts`), `assignColors` (`core/colors.ts`), `saveDay` (`persistence/storage.ts`).

**Reference spec:** `docs/superpowers/specs/2026-06-06-todoist-import-design.md`

**Conventions to follow (from the existing codebase):**
- Pure functions return new objects, never mutate (`core/model.ts`).
- Store actions read `get()`, then `commit(set, doc, settings)` which calls `saveDay` + recomputes `colorMap`.
- Tests use Vitest (`describe`/`it`/`expect`), Testing Library for components, `localStorage.clear()` in `beforeEach` for store/persistence tests.
- Run a single test file with: `npm test -- --run <path>` (from the `timeboprint/` directory). Run everything with `npm test -- --run`.
- All non-printing UI carries the `no-print` class.

---

### Task 1: Model — tray + import timestamp fields

**Files:**
- Modify: `timeboprint/src/core/model.ts:19-26` (`DayDoc`), `:45-54` (`newDay`)
- Test: `timeboprint/src/core/model.test.ts`

- [ ] **Step 1: Write the failing test**

Add to `timeboprint/src/core/model.test.ts`:

```typescript
import { newDay } from './model';
import { DEFAULT_SETTINGS } from '../constants';

describe('newDay todoist fields', () => {
  it('initializes an empty tray and no import timestamp', () => {
    const doc = newDay('2026-06-07', DEFAULT_SETTINGS);
    expect(doc.unscheduled).toEqual([]);
    expect(doc.todoistImportedAt).toBeUndefined();
  });
});
```

(If `model.test.ts` already imports `describe/it/expect` at the top, do not re-import them; Vitest globals are enabled in this project, so bare `describe`/`it`/`expect` also work — match the existing file's style.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/core/model.test.ts`
Expected: FAIL — `unscheduled` is `undefined`, not `[]`.

- [ ] **Step 3: Add the fields**

In `timeboprint/src/core/model.ts`, extend the `DayDoc` interface (after `blocks: Block[];` on line 25):

```typescript
export interface DayDoc {
  date: string; // YYYY-MM-DD
  startHour: number;
  endHour: number;
  title: string;
  quote: string;
  blocks: Block[];
  unscheduled?: Block[];      // screen-only tray (imported, not yet placed)
  todoistImportedAt?: string; // ISO timestamp; set once import succeeds for the day
}
```

In `newDay`, add `unscheduled: []` to the returned object (after the `blocks:` line):

```typescript
export function newDay(date: string, settings: Settings, startHour = 6, endHour = 23): DayDoc {
  return {
    date,
    startHour,
    endHour,
    title: DEFAULT_TITLE,
    quote: DEFAULT_QUOTE,
    blocks: settings.skeleton.map((b) => ({ ...b, id: nanoid() })),
    unscheduled: [],
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/core/model.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/core/model.ts timeboprint/src/core/model.test.ts
git commit -m "feat(model): tray and todoist import timestamp on DayDoc"
```

---

### Task 2: Todoist API client (`integrations/todoist.ts`)

**Files:**
- Create: `timeboprint/src/integrations/todoist.ts`
- Test: `timeboprint/src/integrations/todoist.test.ts`

- [ ] **Step 1: Write the failing test**

Create `timeboprint/src/integrations/todoist.test.ts`:

```typescript
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchAllTasks, TodoistError } from './todoist';

afterEach(() => vi.restoreAllMocks());

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body } as unknown as Response;
}

describe('fetchAllTasks', () => {
  it('sends the bearer token and returns the results array', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ results: [{ id: 'a1', content: 'Task A' }], next_cursor: null }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const tasks = await fetchAllTasks('TOKEN123');

    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe('a1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/v1/tasks');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer TOKEN123' });
  });

  it('follows next_cursor pagination until exhausted', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: 'p1', content: 'A' }], next_cursor: 'CUR2' }))
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: 'p2', content: 'B' }], next_cursor: null }));
    vi.stubGlobal('fetch', fetchMock);

    const tasks = await fetchAllTasks('T');

    expect(tasks.map((t) => t.id)).toEqual(['p1', 'p2']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=CUR2');
  });

  it('throws TodoistError on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, false, 401)));
    await expect(fetchAllTasks('bad')).rejects.toBeInstanceOf(TodoistError);
  });

  it('throws TodoistError on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(fetchAllTasks('T')).rejects.toBeInstanceOf(TodoistError);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/integrations/todoist.test.ts`
Expected: FAIL — cannot find module `./todoist`.

- [ ] **Step 3: Implement the client**

Create `timeboprint/src/integrations/todoist.ts`:

```typescript
const BASE = 'https://api.todoist.com/api/v1/tasks';

export interface TodoistTask {
  id: string;
  content: string;
  due?: { date: string; datetime?: string };
  duration?: { amount: number; unit: 'minute' | 'hour' };
}

export class TodoistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TodoistError';
  }
}

interface TaskPage {
  results: TodoistTask[];
  next_cursor: string | null;
}

/**
 * Fetch every active task for the account, following cursor pagination.
 * Browser-direct call: Todoist v1 sends `Access-Control-Allow-Origin: *`, so a
 * Bearer token works WITHOUT `credentials` (wildcard CORS forbids credentialed requests).
 */
export async function fetchAllTasks(token: string): Promise<TodoistTask[]> {
  const all: TodoistTask[] = [];
  let cursor: string | null = null;

  do {
    const url = cursor ? `${BASE}?cursor=${encodeURIComponent(cursor)}` : BASE;
    let res: Response;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    } catch {
      throw new TodoistError('Could not reach Todoist. Check your connection.');
    }
    if (!res.ok) {
      throw new TodoistError(
        res.status === 401 || res.status === 403
          ? 'Todoist rejected the token. Check it in Settings.'
          : `Todoist request failed (HTTP ${res.status}).`,
      );
    }
    const page = (await res.json()) as TaskPage;
    all.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);

  return all;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/integrations/todoist.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/integrations/todoist.ts timeboprint/src/integrations/todoist.test.ts
git commit -m "feat(integrations): Todoist API client with cursor pagination"
```

---

### Task 3: Pure selection — `selectForDay`

**Files:**
- Create: `timeboprint/src/core/todoistImport.ts`
- Test: `timeboprint/src/core/todoistImport.test.ts`

- [ ] **Step 1: Write the failing test**

Create `timeboprint/src/core/todoistImport.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { selectForDay } from './todoistImport';
import type { TodoistTask } from '../integrations/todoist';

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
    // viewing a non-today day: overdue is NOT pulled in
    expect(selectForDay([overdue], '2026-06-10', today)).toEqual([]);
  });

  it('drops future tasks and tasks with no due date', () => {
    const out = selectForDay([task('future', '2026-06-09'), task('nodue')], '2026-06-07', today);
    expect(out).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/core/todoistImport.test.ts`
Expected: FAIL — `selectForDay` not exported.

- [ ] **Step 3: Implement `selectForDay`**

Create `timeboprint/src/core/todoistImport.ts`:

```typescript
import { nanoid } from 'nanoid';
import { snapMinutes } from './time';
import type { Block, DayDoc } from './model';
import type { TodoistTask } from '../integrations/todoist';
import { TASK_PALETTE } from '../constants';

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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/core/todoistImport.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/core/todoistImport.ts timeboprint/src/core/todoistImport.test.ts
git commit -m "feat(core): selectForDay picks due/overdue Todoist tasks"
```

---

### Task 4: Pure mapping — `mapTask`

**Files:**
- Modify: `timeboprint/src/core/todoistImport.ts`
- Test: `timeboprint/src/core/todoistImport.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/core/todoistImport.test.ts`:

```typescript
import { mapTask } from './todoistImport';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/core/todoistImport.test.ts`
Expected: FAIL — `mapTask` not exported.

- [ ] **Step 3: Implement `mapTask`**

Append to `timeboprint/src/core/todoistImport.ts`:

```typescript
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/core/todoistImport.test.ts`
Expected: PASS (all `mapTask` + `selectForDay` tests).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/core/todoistImport.ts timeboprint/src/core/todoistImport.test.ts
git commit -m "feat(core): mapTask converts Todoist tasks to grid/tray blocks"
```

---

### Task 5: Pure merge — `mergeImport`

**Files:**
- Modify: `timeboprint/src/core/todoistImport.ts`
- Test: `timeboprint/src/core/todoistImport.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/core/todoistImport.test.ts`:

```typescript
import { mergeImport } from './todoistImport';
import type { DayDoc } from './model';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/core/todoistImport.test.ts`
Expected: FAIL — `mergeImport` not exported.

- [ ] **Step 3: Implement `mergeImport`**

Append to `timeboprint/src/core/todoistImport.ts`:

```typescript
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/core/todoistImport.test.ts`
Expected: PASS (all tests in the file).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/core/todoistImport.ts timeboprint/src/core/todoistImport.test.ts
git commit -m "feat(core): mergeImport composes selection + mapping, dedup by sourceId"
```

---

### Task 6: Store — auto-import on open (`runImport`, `importing`, `importError`)

**Files:**
- Modify: `timeboprint/src/store/usePlanner.ts`
- Test: `timeboprint/src/store/usePlanner.import.test.ts` (new file, keeps the mock isolated)

- [ ] **Step 1: Write the failing test**

Create `timeboprint/src/store/usePlanner.import.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../integrations/todoist', () => ({
  fetchAllTasks: vi.fn(),
  TodoistError: class TodoistError extends Error {},
}));

import { usePlanner } from './usePlanner';
import { fetchAllTasks, TodoistError } from '../integrations/todoist';
import type { TodoistTask } from '../integrations/todoist';

const fetchMock = vi.mocked(fetchAllTasks);

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  usePlanner.setState({ doc: null, importing: false, importError: null });
});

const timed = (id: string, date: string): TodoistTask => ({
  id, content: id, due: { date, datetime: `${date}T09:00:00` },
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

  it('sets importError on failure and leaves todoistImportedAt empty', async () => {
    fetchMock.mockRejectedValue(new TodoistError('nope'));
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' });
    usePlanner.getState().openDate('2026-06-07');
    await vi.waitFor(() => expect(usePlanner.getState().importError).toBe('nope'));
    expect(usePlanner.getState().doc!.todoistImportedAt).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/store/usePlanner.import.test.ts`
Expected: FAIL — `runImport`/`importing`/`importError` don't exist on the store.

- [ ] **Step 3: Implement the store changes**

In `timeboprint/src/store/usePlanner.ts`:

Update the imports at the top of the file:

```typescript
import { create } from 'zustand';
import {
  addBlock, createBlock, deleteBlock, moveBlock, newDay, resizeBlock, updateBlock,
  type Block, type DayDoc, type Settings,
} from '../core/model';
import { assignColors } from '../core/colors';
import { snapMinutes, clamp, COLS } from '../core/time';
import { DEFAULT_SETTINGS } from '../constants';
import { loadDay, loadSettings, saveDay, saveSettings } from '../persistence/storage';
import { fetchAllTasks, TodoistError } from '../integrations/todoist';
import { mergeImport } from '../core/todoistImport';
```

Add to the `PlannerState` interface (after `colorMap: Record<string, string>;`):

```typescript
  importing: boolean;
  importError: string | null;
```

and add these action signatures (after `setText`):

```typescript
  runImport: (date: string) => Promise<void>;
  scheduleFromTray: (id: string, to: { startMin: number; colStart: number }) => void;
  discardFromTray: (id: string) => void;
  dismissImportError: () => void;
```

Add a local helper near the top-level helpers (after `commit`):

```typescript
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
```

In the store object, add the initial state values (next to `colorMap: {}`):

```typescript
  importing: false,
  importError: null,
```

Replace `openDate` so it kicks off the import (fire-and-forget):

```typescript
  openDate: (date) => {
    const settings = get().settings;
    const doc = loadDay(date) ?? newDay(date, settings);
    saveDay(doc);
    set({ doc, selectedId: null, colorMap: recolor(doc, settings), importError: null });
    if (settings.todoistToken && !doc.todoistImportedAt) {
      void get().runImport(date);
    }
  },
```

Add the new actions (place them after `setText`):

```typescript
  runImport: async (date) => {
    const { settings } = get();
    if (!settings.todoistToken) return;
    set({ importing: true, importError: null });
    try {
      const tasks = await fetchAllTasks(settings.todoistToken);
      const current = get().doc;
      if (!current || current.date !== date) {
        set({ importing: false });
        return; // user navigated away; drop the result
      }
      const merged = { ...mergeImport(current, tasks, todayISO()), todoistImportedAt: new Date().toISOString() };
      saveDay(merged);
      set({ doc: merged, colorMap: recolor(merged, settings), importing: false });
    } catch (e) {
      set({
        importing: false,
        importError: e instanceof TodoistError ? e.message : 'Todoist import failed.',
      });
    }
  },

  dismissImportError: () => set({ importError: null }),
```

(`scheduleFromTray` and `discardFromTray` are added in Task 7 — leave their signatures in the interface now. To keep TypeScript happy between tasks, add temporary stubs right after `dismissImportError` and replace them in Task 7:

```typescript
  scheduleFromTray: () => {},
  discardFromTray: () => {},
```
The Vitest run does not type-check, so the Task 6 tests pass regardless of the stubs.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/store/usePlanner.import.test.ts`
Expected: PASS (4 tests).

Also re-run the existing store tests to confirm no regression:
Run: `npm test -- --run src/store/usePlanner.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/store/usePlanner.ts timeboprint/src/store/usePlanner.import.test.ts
git commit -m "feat(store): auto-import Todoist on openDate with importing/error state"
```

---

### Task 7: Store — `scheduleFromTray` + `discardFromTray`

**Files:**
- Modify: `timeboprint/src/store/usePlanner.ts`
- Test: `timeboprint/src/store/usePlanner.import.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/store/usePlanner.import.test.ts`:

```typescript
import type { Block, DayDoc } from '../core/model';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/store/usePlanner.import.test.ts`
Expected: FAIL — the Task-6 stubs do nothing, so the block is not moved.

- [ ] **Step 3: Implement the actions**

In `timeboprint/src/store/usePlanner.ts`, replace the two stubs from Task 6 with:

```typescript
  scheduleFromTray: (id, to) => {
    const { doc, settings } = get();
    if (!doc?.unscheduled) return;
    const block = doc.unscheduled.find((b) => b.id === id);
    if (!block) return;
    const startMin = snapMinutes(to.startMin);
    const dur = block.endMin - block.startMin;
    const placed: Block = {
      ...block,
      startMin,
      endMin: startMin + dur,
      colStart: clamp(to.colStart, 0, COLS - block.colSpan),
    };
    const next: DayDoc = {
      ...doc,
      blocks: [...doc.blocks, placed],
      unscheduled: doc.unscheduled.filter((b) => b.id !== id),
    };
    commit(set, next, settings);
    set({ selectedId: placed.id });
  },

  discardFromTray: (id) => {
    const { doc, settings } = get();
    if (!doc?.unscheduled) return;
    const next: DayDoc = { ...doc, unscheduled: doc.unscheduled.filter((b) => b.id !== id) };
    commit(set, next, settings);
  },
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/store/usePlanner.import.test.ts`
Expected: PASS (all tests in the file).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/store/usePlanner.ts timeboprint/src/store/usePlanner.import.test.ts
git commit -m "feat(store): scheduleFromTray and discardFromTray actions"
```

---

### Task 8: Settings — Todoist token field

**Files:**
- Modify: `timeboprint/src/ui/SettingsDialog.tsx`
- Test: `timeboprint/src/ui/SettingsDialog.test.tsx`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/ui/SettingsDialog.test.tsx` (match the existing file's import style; it already renders `SettingsDialog` after opening a day — reuse that setup rather than duplicating imports if they exist). Add:

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsDialog } from './SettingsDialog';
import { usePlanner } from '../store/usePlanner';

describe('SettingsDialog todoist token', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('writes the typed token into settings', () => {
    render(<SettingsDialog onClose={() => {}} />);
    const field = screen.getByLabelText('Todoist API token');
    fireEvent.change(field, { target: { value: 'abc123' } });
    expect(usePlanner.getState().settings.todoistToken).toBe('abc123');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/ui/SettingsDialog.test.tsx`
Expected: FAIL — no element labelled "Todoist API token".

- [ ] **Step 3: Add the field**

In `timeboprint/src/ui/SettingsDialog.tsx`, add `settings` and `updateSettings` to the store hooks at the top of the component (alongside the existing `doc`/`setRange`/etc.):

```typescript
  const settings = usePlanner((s) => s.settings);
  const updateSettings = usePlanner((s) => s.updateSettings);
```

Then add the field after the Quote `<label>` (before the first `<hr />`):

```typescript
        <br />
        <label>Todoist API token{' '}
          <input
            aria-label="Todoist API token"
            type="password"
            value={settings.todoistToken ?? ''}
            onChange={(e) => updateSettings({ todoistToken: e.target.value })}
          />
        </label>
        <div style={{ fontSize: 11, color: '#666' }}>
          Todoist → Settings → Integrations → Developer → API token.
        </div>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/ui/SettingsDialog.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/ui/SettingsDialog.tsx timeboprint/src/ui/SettingsDialog.test.tsx
git commit -m "feat(ui): Todoist API token field in Settings"
```

---

### Task 9: Toolbar — importing indicator + error banner

**Files:**
- Modify: `timeboprint/src/ui/Toolbar.tsx`
- Test: `timeboprint/src/ui/Toolbar.test.tsx`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/ui/Toolbar.test.tsx` (reuse existing imports/setup; it already renders `Toolbar` after opening a day):

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { Toolbar } from './Toolbar';
import { usePlanner } from '../store/usePlanner';

describe('Toolbar import status', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('shows an importing indicator when importing is true', () => {
    usePlanner.setState({ importing: true });
    render(<Toolbar />);
    expect(screen.getByText(/importing/i)).toBeInTheDocument();
  });

  it('shows a dismissible error banner when importError is set', () => {
    usePlanner.setState({ importError: 'Todoist rejected the token.' });
    render(<Toolbar />);
    expect(screen.getByText('Todoist rejected the token.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(usePlanner.getState().importError).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/ui/Toolbar.test.tsx`
Expected: FAIL — no "importing" text / no dismiss button.

- [ ] **Step 3: Add the indicator and banner**

In `timeboprint/src/ui/Toolbar.tsx`, add the store reads (after the existing `usePlanner` hooks, before the `if (!doc)` guard):

```typescript
  const importing = usePlanner((s) => s.importing);
  const importError = usePlanner((s) => s.importError);
  const dismissImportError = usePlanner((s) => s.dismissImportError);
```

Replace the single returned `<div className="toolbar …">…</div>` with a fragment that adds the importing label and the banner:

```typescript
  return (
    <>
      <div className="toolbar no-print" style={{ display: 'flex', gap: 8, padding: 8, alignItems: 'center' }}>
        <button aria-label="Previous day" onClick={() => openDate(addDays(doc.date, -1))}>◀</button>
        <input type="date" value={doc.date} onChange={(e) => openDate(e.target.value)} />
        <button aria-label="Next day" onClick={() => openDate(addDays(doc.date, 1))}>▶</button>
        <button onClick={() => addManualBlock({ startMin: doc.startHour * 60, colStart: 0 })}>Add block</button>
        <button disabled={!selectedId} onClick={() => selectedId && remove(selectedId)}>Delete</button>
        <button onClick={() => window.print()}>Print</button>
        {onOpenSettings && <button onClick={onOpenSettings}>⚙ Settings</button>}
        {importing && <span style={{ fontSize: 12, color: '#666' }}>Importing…</span>}
      </div>
      {importError && (
        <div className="no-print" role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px', background: '#fdecea', color: '#611a15', fontSize: 13 }}>
          <span>{importError}</span>
          <button aria-label="Dismiss" onClick={dismissImportError}>✕</button>
        </div>
      )}
    </>
  );
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/ui/Toolbar.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/ui/Toolbar.tsx timeboprint/src/ui/Toolbar.test.tsx
git commit -m "feat(ui): Toolbar importing indicator and error banner"
```

---

### Task 10: Tray component

**Files:**
- Create: `timeboprint/src/ui/Tray.tsx`
- Modify: `timeboprint/src/ui/planner.css` (append tray styles)
- Test: `timeboprint/src/ui/Tray.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `timeboprint/src/ui/Tray.test.tsx`:

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Tray } from './Tray';
import { usePlanner } from '../store/usePlanner';
import type { Block, DayDoc } from '../core/model';

const trayBlock = (id: string, label: string): Block => ({
  id, label, startMin: 360, endMin: 390, colStart: 0, colSpan: 2, color: '#ccc', source: 'todoist', sourceId: id,
});

beforeEach(() => {
  localStorage.clear();
  const doc: DayDoc = {
    date: '2026-06-07', startHour: 6, endHour: 23, title: 't', quote: 'q',
    blocks: [], unscheduled: [trayBlock('a', 'Buy milk')],
  };
  usePlanner.setState({ doc });
});

describe('Tray', () => {
  it('lists unscheduled task labels', () => {
    render(<Tray />);
    expect(screen.getByText('Buy milk')).toBeInTheDocument();
  });

  it('discards a task via its delete control', () => {
    render(<Tray />);
    fireEvent.click(screen.getByRole('button', { name: /discard buy milk/i }));
    expect(usePlanner.getState().doc!.unscheduled).toHaveLength(0);
  });

  it('renders nothing when the tray is empty', () => {
    usePlanner.setState({ doc: { ...usePlanner.getState().doc!, unscheduled: [] } });
    const { container } = render(<Tray />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is marked no-print', () => {
    const { container } = render(<Tray />);
    expect(container.querySelector('.no-print')).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/ui/Tray.test.tsx`
Expected: FAIL — cannot find module `./Tray`.

- [ ] **Step 3: Implement the Tray**

Create `timeboprint/src/ui/Tray.tsx`:

```typescript
import { usePlanner } from '../store/usePlanner';

const ROW_H = 34; // keep in sync with --row-h in planner.css (and Planner.tsx)

/**
 * Screen-only panel of imported-but-unplaced tasks. Each chip can be dragged onto
 * the grid: on pointer release over the `.blocks` layer we invert its geometry to a
 * startMin/colStart and hand it to the store. A discard control drops a task.
 */
export function Tray() {
  const unscheduled = usePlanner((s) => s.doc?.unscheduled ?? []);
  const startHour = usePlanner((s) => s.doc?.startHour ?? 0);
  const schedule = usePlanner((s) => s.scheduleFromTray);
  const discard = usePlanner((s) => s.discardFromTray);

  if (unscheduled.length === 0) return null;

  function onChipPointerDown(id: string, e: React.PointerEvent) {
    e.preventDefault();
    function onUp(ev: PointerEvent) {
      window.removeEventListener('pointerup', onUp);
      const layer = document.querySelector('.blocks');
      if (!layer) return;
      const rect = layer.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) {
        return; // released outside the grid: leave the task in the tray
      }
      const startMin = startHour * 60 + ((ev.clientY - rect.top) / ROW_H) * 60;
      const colStart = Math.floor(((ev.clientX - rect.left) / rect.width) * 4);
      schedule(id, { startMin, colStart });
    }
    window.addEventListener('pointerup', onUp);
  }

  return (
    <div className="tray no-print">
      <div className="tray__title">Unscheduled ({unscheduled.length}) — drag onto the grid</div>
      <div className="tray__chips">
        {unscheduled.map((b) => (
          <div key={b.id} className="tray__chip" onPointerDown={(e) => onChipPointerDown(b.id, e)}>
            <span className="tray__label">{b.label}</span>
            <button
              aria-label={`Discard ${b.label}`}
              className="tray__discard"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => discard(b.id)}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
```

Append to `timeboprint/src/ui/planner.css`:

```css
.tray { margin: 8px auto 0; max-width: 210mm; padding: 8px 10mm; }
.tray__title { font-size: 12px; color: #666; margin-bottom: 6px; }
.tray__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tray__chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px;
  border: 1px solid #bbb; border-radius: 4px; background: #f6f6f6; cursor: grab; font-size: 13px; }
.tray__discard { border: none; background: transparent; cursor: pointer; font-size: 12px; line-height: 1; padding: 0; }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/ui/Tray.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/ui/Tray.tsx timeboprint/src/ui/Tray.test.tsx timeboprint/src/ui/planner.css
git commit -m "feat(ui): draggable Tray for unscheduled Todoist tasks"
```

---

### Task 11: Render the Tray in the Planner

**Files:**
- Modify: `timeboprint/src/ui/Planner.tsx`
- Test: `timeboprint/src/ui/Planner.test.tsx`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/ui/Planner.test.tsx` (reuse the existing imports/setup that render `Planner` after opening a day):

```typescript
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';

describe('Planner tray rendering', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('renders unscheduled tasks from the tray', () => {
    const doc = usePlanner.getState().doc!;
    usePlanner.setState({
      doc: {
        ...doc,
        unscheduled: [{ id: 'u1', label: 'Tray task', startMin: 360, endMin: 390, colStart: 0, colSpan: 2, color: '#ccc', source: 'todoist', sourceId: 'u1' }],
      },
    });
    render(<Planner />);
    expect(screen.getByText('Tray task')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run src/ui/Planner.test.tsx`
Expected: FAIL — "Tray task" not rendered.

- [ ] **Step 3: Render `<Tray>`**

In `timeboprint/src/ui/Planner.tsx`, add the import (after the `Legend` import):

```typescript
import { Tray } from './Tray';
```

Then wrap the returned `.page` div and the new `<Tray />` in a fragment (the tray is screen-only and lives outside the printed page). Replace the entire `return ( … )` with:

```typescript
  return (
    <>
      <div className="page">
        <div className="page__title"><span>{doc.title}</span></div>
        <div className="page__date">………………  ………  {doc.date.slice(0, 4)}</div>
        <div className="page__quote">{doc.quote}</div>

        <div className="colhead">
          {['00', '15', '30', '45'].map((c, i) => (
            <div key={c}>:{c}<span className="mid"> &nbsp;:{['07','22','37','52'][i]}</span></div>
          ))}
        </div>

        <div className="grid" style={{ height: gridHeight }}>
          {hours.map((h) => (
            <div className="grid__row" key={h}>
              <div className="grid__hour">{h}</div>
              <div className="grid__cells">
                {[1, 2, 3].map((n) => (
                  <div key={`c${n}`} className="col" style={{ left: `${(n / 4) * 100}%` }} />
                ))}
                {[0.5, 1.5, 2.5, 3.5].map((n) => (
                  <div key={`m${n}`} className="col mid" style={{ left: `${(n / 4) * 100}%` }} />
                ))}
              </div>
            </div>
          ))}

          <div className="blocks">
            {doc.blocks.map((b) => (
              <BlockView
                key={b.id}
                block={b}
                startHour={doc.startHour}
                rowH={ROW_H}
                totalMin={totalMin}
                refNumber={refMap.get(b.id)}
              />
            ))}
          </div>
        </div>

        <Legend entries={legendRows} />
      </div>
      <Tray />
    </>
  );
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run src/ui/Planner.test.tsx`
Expected: PASS.

- [ ] **Step 5: Run the whole suite + build**

Run: `npm test -- --run`
Expected: all tests PASS.

Run: `npm run build`
Expected: TypeScript compiles and Vite builds with no errors. (Any temporary stubs from Task 6 must be gone — `scheduleFromTray`/`discardFromTray` are fully implemented.)

- [ ] **Step 6: Commit**

```bash
git add timeboprint/src/ui/Planner.tsx timeboprint/src/ui/Planner.test.tsx
git commit -m "feat(ui): render unscheduled Tray below the planner page"
```

---

## Self-Review notes

- **Spec coverage:** `integrations/todoist.ts` (Task 2 — §Architecture 1), `core/todoistImport.ts` `selectForDay`/`mapTask`/`mergeImport` (Tasks 3–5 — §2), model fields (Task 1 — §3), store `importing`/`importError`/auto-import/`runImport`/`scheduleFromTray`/`dismissImportError` (Tasks 6–7 — §4; `discardFromTray` covers the spec's "delete control to discard a task" in §5/Tray), Settings token field (Task 8 — §5), Toolbar indicator+banner (Task 9 — §5), Tray (Task 10 — §5), Planner renders Tray screen-only (Task 11 — §5). Error handling (§Error handling) is realized by `runImport`'s try/catch leaving `todoistImportedAt` unset on failure (retry next open) and the no-print banner.
- **Type consistency:** `fetchAllTasks(token): Promise<TodoistTask[]>`, `selectForDay(tasks, plannerDate, today)`, `mapTask(task, range): { block; place }`, `mergeImport(doc, tasks, today): DayDoc`, `scheduleFromTray(id, { startMin, colStart })`, `discardFromTray(id)` — names/signatures identical across tasks and tests.
- **Drag testability caveat:** jsdom's `getBoundingClientRect` returns zeros, so the Tray's drag-to-grid geometry is not unit-tested at the DOM level; the *placement logic* it depends on (`scheduleFromTray`) is fully covered in Task 7. Tray tests cover render, discard, empty, and `no-print`.
```