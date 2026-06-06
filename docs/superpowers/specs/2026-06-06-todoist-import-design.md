# TimeboPrint — Todoist Import (Design)

**Date:** 2026-06-06
**Status:** Approved for planning
**Depends on:** `core/model` (`Block`, `DayDoc`, `Settings.todoistToken`), `store/usePlanner` (`openDate`, recolor/save), `ui/Planner`, `ui/Toolbar`, `ui/SettingsDialog`, `persistence/storage`. The barcode feature already renders any `source: 'todoist'` block with a `sourceId` in the printed legend.
**Sibling specs:** Todoist barcodes (done). Google Calendar import (future, separate).

## Goal

Pull a day's Todoist tasks into the planner so they can be arranged on the time grid and
printed (with their barcodes). Tasks that already have a time auto-place on the grid; the rest
land in a screen-only **tray** the user drags onto the grid. No backend — the browser calls the
Todoist API directly with a personal token.

## Decisions (from brainstorming)

- **Which tasks:** for the open day — tasks due on that date, plus (only when the open day is the
  real today) overdue tasks. Selection is computed client-side from each task's due date.
- **Timed tasks** (have a `due.datetime`, and the time falls inside the planner's hour range) →
  placed on the grid. **Untimed** (date-only) or timed-but-out-of-range → the tray.
- **Trigger:** automatic on the first open of a day (a persisted flag prevents re-fetching). No
  manual refresh button (easy to add later).
- **Auth:** personal API token, pasted in Settings, stored in `localStorage`.
- **Read-only:** no write-back to Todoist; completion is handled by the user's separate barcode app.

## Feasibility (verified)

Todoist API v1 returns `Access-Control-Allow-Origin: *` on all non-OAuth endpoints, so a browser
`fetch` works when the personal token is sent as `Authorization: Bearer <token>` **without**
`credentials: 'include'` (wildcard CORS forbids credentialed requests). Task IDs are ~16-char
alphanumeric (e.g. `6HWcc9PJCvPjCxC9`) — exactly the format the Code 128 barcode was sized for.

## Architecture

### 1. `integrations/todoist.ts` — API client (the only impure unit)

- `fetchAllTasks(token: string): Promise<TodoistTask[]>` — `GET https://api.todoist.com/api/v1/tasks`,
  `Authorization: Bearer <token>`, following pagination via the response `next_cursor` until
  exhausted. Throws `TodoistError` (with a friendly message) on non-2xx or network failure.
- `TodoistTask` (only the fields we use): `{ id: string; content: string; due?: { date: string; datetime?: string }; duration?: { amount: number; unit: 'minute' | 'hour' } }`.

Fetching *all* active tasks (then selecting client-side) avoids Todoist's locale-sensitive
date-filter syntax and keeps selection a pure, testable function. Personal accounts have at most
a few hundred active tasks, so this is cheap.

### 2. `core/todoistImport.ts` — pure mapping & selection (no UI, no network)

- `selectForDay(tasks, plannerDate, today): TodoistTask[]` — keep a task when its due date equals
  `plannerDate`, or (when `plannerDate === today`) its due date is before today (overdue). Tasks
  with no due date are dropped. Dates compared as `YYYY-MM-DD` strings.
- `mapTask(task, range: { startHour: number; endHour: number }): { block: Block; place: 'grid' | 'tray' }`
  - `block`: `{ id: nanoid(), label: content, source: 'todoist', sourceId: task.id, color: <palette[0] placeholder>, colStart: 0, colSpan: 2, startMin, endMin }`.
  - **Timed:** `due.datetime` present → `startMin = snap15(localHours*60 + localMinutes)` (datetime
    read in the browser's local timezone). `durationMin` = from `duration` (`hour` → ×60), else
    `30`, snapped to 15. If `startMin` is within `[startHour*60, (endHour+1)*60)` → `place: 'grid'`
    with `endMin = startMin + durationMin`. Otherwise `place: 'tray'`.
  - **Untimed / out-of-range:** `place: 'tray'`, with a default `startMin = startHour*60`,
    `endMin = startHour*60 + 30` (size used when later dragged onto the grid).
- `mergeImport(doc, tasks, today): DayDoc` — composes the two functions above: selects via
  `selectForDay(tasks, doc.date, today)`, maps each with `mapTask(task, { startHour: doc.startHour,
  endHour: doc.endHour })`, then for every mapped task whose `sourceId` is not already present in
  `doc.blocks` or `doc.unscheduled`, appends the block to `doc.blocks` (grid) or `doc.unscheduled`
  (tray) per its `place`. Returns a new `DayDoc`; never mutates or removes existing blocks.
  Deduplication is by `sourceId`.

### 3. `core/model.ts` — small additions

- `DayDoc.unscheduled?: Block[]` — the tray. `newDay()` initializes it to `[]`.
- `DayDoc.todoistImportedAt?: string` — ISO timestamp set once import succeeds for the day.

Both optional, so previously-saved days load unchanged.

### 4. `store/usePlanner.ts` — auto-import + tray actions

- New state: `importing: boolean`, `importError: string | null`.
- `openDate(date)` (existing): after loading/creating the day, if `settings.todoistToken` is set
  and `doc.todoistImportedAt` is empty, fire `runImport(date)` (async, non-blocking — the page
  renders immediately).
- `runImport(date)` (internal): set `importing`; `fetchAllTasks` → `mergeImport`; if the open date
  is still `date`, set `todoistImportedAt = now`, recolor, save, update state; clear `importing`.
  On `TodoistError`, set `importError` and leave `todoistImportedAt` unset (retries next open).
  Never throws into the UI.
- `scheduleFromTray(id, { startMin, colStart })`: move a block from `doc.unscheduled` to
  `doc.blocks` with snapped `startMin`/`colStart` (duration preserved), recolor, save.
- `dismissImportError()`: clears `importError`.

### 5. UI

- **`ui/Tray.tsx`** (new, `.no-print`): a panel listing `doc.unscheduled` tasks as chips. Each chip
  is draggable onto the grid; on drop, compute `startMin`/`colStart` from the cursor position
  relative to the grid's bounding rect (same pointer-drag pattern as `BlockView`), then call
  `scheduleFromTray`. A chip also has a small delete control to discard a task.
- **`ui/Toolbar.tsx`** (modify): show an `importing` spinner/label and, when `importError` is set, a
  dismissible non-printing banner.
- **`ui/SettingsDialog.tsx`** (modify): add a **Todoist API token** field bound to
  `settings.todoistToken` (via existing `updateSettings`), with a one-line hint on where to find it.
- **`ui/Planner.tsx`** (modify): render `<Tray>` alongside the page (screen only). The printed grid
  and barcode legend are unchanged — they read `doc.blocks`, which never contains tray items.

## Data flow

`openDate` → load day → (token & not yet imported) → `fetchAllTasks` (impure) →
`mergeImport` (pure; selects + maps internally) → `doc.blocks` (timed) / `doc.unscheduled`
(tray) → recolor + save. User drags tray → grid (`scheduleFromTray`) → block joins `doc.blocks`,
gets a barcode in the legend, and prints.

## Error handling

- **No token:** auto-import silently skips; Settings shows a hint. Nothing breaks.
- **Network / HTTP / bad token:** `importError` banner (dismissible, `.no-print`); page fully
  usable; import retries on next open of the day.
- **Storage failures:** already handled by `persistence/storage` (`safeSet` try/catch).
- Import is **never destructive** — it only adds tasks not already present.

## Known simplifications (documented, accepted)

- Token in `localStorage` (local personal tool).
- `due.datetime` interpreted in the browser's local timezone.
- Fetches all active tasks then selects client-side (avoids locale date-filter syntax).
- Tasks completed/deleted in Todoist after import are not auto-removed; delete them manually.
- Import runs once per day; no manual refresh (additive change later if wanted).

## Testing

**Pure (`core/todoistImport.test.ts`):**
- `selectForDay`: due == date kept; overdue kept only when date is today; future/other-day dropped;
  no-due dropped.
- `mapTask`: timed-in-range → grid with correct `startMin`/`endMin`; duration minute vs hour;
  default 30; snapping to 15; timed-out-of-range → tray; untimed → tray; `sourceId` = task id.
- `mergeImport`: new tasks added to grid/tray by placement; existing `sourceId` skipped (no dupes);
  existing blocks untouched.

**Client (`integrations/todoist.test.ts`):** `fetchAllTasks` against a mocked `fetch` — sends the
Bearer header, follows `next_cursor` pagination, throws `TodoistError` on non-2xx.

**Store (`store/usePlanner.test.ts` additions):** with `fetchAllTasks` mocked — `openDate` auto-imports
when a token is set and the day is fresh; sets `todoistImportedAt`; does not re-import a day that
already has it; `importError` set on failure with `todoistImportedAt` left empty; `scheduleFromTray`
moves a task from `unscheduled` to `blocks`.

**UI:** Settings token field updates settings; Tray renders unscheduled tasks and `scheduleFromTray`
places one onto the grid; tray is not present in print output (carries `.no-print`).

## Out of scope

OAuth; write-back / completing tasks; manual refresh button; recurring-task expansion; project/label
filtering or coloring; multi-timezone correctness; Google Calendar (separate spec).
