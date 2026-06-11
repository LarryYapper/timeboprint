# Editorial Refresh + Day-Ahead Import Toggle — Design

**Date:** 2026-06-11
**Status:** Approved (visual companion, direction B "Editorial paper")

Two changes land together:

1. **Today / Tomorrow import toggle** — plan a day ahead from Todoist.
2. **Editorial-paper visual system** — warm paper, serif printed-document voice, walnut accent, earthy blocks, and the unscheduled tray moved to a right-hand rail.

---

## 1. Today / Tomorrow import toggle

**Need:** Build *tomorrow's* sheet in advance, pulling tomorrow's tasks plus today's leftovers and overdue, so nothing falls through.

**Behavior**
- A segmented toggle (`Today` | `Tomorrow`) sits in the toolbar, left of `↻ Todoist`, shown only when a Todoist token is set.
- Picking a segment sets `importHorizon` **and** jumps the sheet's date: `Today` → real today, `Tomorrow` → today + 1.
- Import is still triggered by the explicit `↻ Todoist` press (switching the toggle does not fire a network call).
- The mode is in-memory; it resets to `Today` on reload.

**Selection (relative to real today)**
- `selectForImport(tasks, today, horizon)` keeps a task when its due date is **≤ cutoff**, where cutoff = `today` (Today mode) or `today + 1` (Tomorrow mode). Overdue is always included (due < today ≤ cutoff). Tasks with no due date are dropped.
- Replaces the old `selectForDay`. Project exclusion (`selectImportableTasks`) is unchanged and still runs first.

**Placement (carry-over → tray)**
- `mapTask(task, range, sheetDate)` auto-drops a task on the **grid** only when it has a `datetime`, its start falls inside the hour range, **and its due `date` equals `sheetDate`** (the open sheet's day).
- Everything else — untimed, or carry-over (today's leftovers + overdue when building tomorrow) — goes to the **tray**. This also fixes today-mode, where overdue timed tasks previously stacked onto the grid.

**Store**
- Add `importHorizon: 'today' | 'tomorrow'` (default `'today'`) and `setImportHorizon(h)` which sets the field and calls `openDate(today | today+1)`.
- `runImport` passes `importHorizon` through to `mergeImport(doc, tasks, today, horizon)`.

---

## 2. Editorial-paper visual system

A clean split: **sans (Inter) for the on-screen chrome, serif (Georgia, no web font) for the printed document's voice.**

**Tokens** (`tokens.css`)
- Type: add `--font-serif: Georgia, 'Times New Roman', serif`.
- Ink: warm near-black `--ink:#241d12`, `--ink-2:#6b5d44`, `--ink-3:#b3a685`.
- Surfaces: `--paper:#fffdf8`, `--desk:#ece4d4`, `--line:#e3dccb`, `--line-quarter:#f0ead9`, `--line-frame:#5b4a2e` (walnut).
- Accent: `--accent:#5b4a2e` (walnut), `--accent-contrast:#ffffff`.

**Printed sheet** (`planner.css` / `Planner.tsx`)
- Title → serif, title-case (e.g. *Timeboxing*), drop the uppercase tracking. Quote → serif italic. Walnut hairline rule + frame. Hour labels and quarter-lines in warm tones.

**Blocks / palette** (`constants.ts`)
- `CATEGORY` and `TASK_PALETTE` retuned to an earthy set (terracotta, wheat, sage, slate, plum, rust). Block label ink stays the warm near-black.

**Chrome** (`ui.css`)
- Toolbar = warm ivory bar; buttons inherit the warm tokens; `.btn--primary` is walnut. Hardcoded grey hovers swapped for warm tints. New `.seg` / `.seg__btn` segmented-control styles (active segment = walnut).
- Settings modal inherits the warm tokens automatically.

**Layout — tray as right rail** (`Planner.tsx` / `planner.css`)
- Wrap `.page` + `<Tray>` in a `.stage` flex row (`align-items:flex-start; justify-content:center; flex-wrap:wrap`).
- `.page` keeps its fixed 210mm width (`flex:0 0 auto`) so the grid is never compressed.
- `.tray` becomes a vertical rail: `flex:1 1 220px; min-width:200px; max-width:280px;` chips stack in a column. It wraps **below** the sheet on narrow viewports.
- The rail is **screen-only** (`Tray` already carries `.no-print`, which `print.css` hides) — it never prints. In print, `.stage` collapses to a plain block.

---

## Files touched
- `core/todoistImport.ts` (+ `.test.ts`) — `selectForImport`, `mapTask(sheetDate)`, `mergeImport(horizon)`.
- `store/usePlanner.ts` (+ import test) — `importHorizon`, `setImportHorizon`, `runImport` wiring.
- `ui/Toolbar.tsx` (+ `.test.tsx`) — segmented toggle.
- `ui/Planner.tsx` — `.stage` wrapper, serif title markup.
- `ui/tokens.css`, `ui/planner.css`, `ui/ui.css`, `ui/print.css` — editorial system + rail.
- `constants.ts` — earthy palette.

## Out of scope (YAGNI)
- Persisting the toggle across reloads. Auto-importing on toggle. Printing the unscheduled list. Custom per-category color editing UI.
