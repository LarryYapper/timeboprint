# TimeboPrint — Timeboxing Planner Editor

**Date:** 2026-06-03
**Status:** Approved design, pending implementation plan

## Purpose

A local web app that recreates the personal "Timeboxing 6.0" daily planner exactly for printing, while making the daily build fast: drag tasks in from Todoist, auto-fetch events from Google Calendar, and move/resize colored time blocks on a grid. The printed output must match the 6.0 PDF template.

## Reference

Source template: `G:\Můj disk\Timeboxing\PDF exporty\Timeboxing 6.0.pdf` — A4 portrait, one day per page. Title "Timeboxing" in a boxed typewriter font, a date line, a Gretchen Rubin quote, then an hour grid (6→23) with four 15-minute columns and faint 7.5-minute mid-ticks. Colored, italic-labeled blocks span time vertically and a sub-range of columns horizontally, sit side-by-side, and use leader dots (● ● ●) to point to edge-aligned labels.

## Decisions (locked)

- **Platform:** Local web app, React + TypeScript + Vite, **no backend**. Run locally, open in browser.
- **Layout fidelity:** Look locked to 6.0. **Start/end hour is configurable** (supports school/summer/weekend variants); fonts, grid, A4 metrics fixed.
- **Snap resolution:** **15 minutes** (the four solid columns). The 7.5-min mid-ticks are *drawn* for fidelity but are **not** snap targets. This was an explicit constraint: do not let sub-15-min snapping become a source of errors.
- **Skeleton:** One editable default set of fixed blocks (sleep, meals, routines, recharge) with the 6.0 category colors. Loaded into each new day; editable per day. (Named per-weekday templates are explicitly out of scope for v1.)
- **Colors:** Skeleton blocks keep fixed category colors. Each Todoist task block gets an auto-assigned **vibrant** color via a graph-coloring pass so that **no two touching blocks share a color**.
- **Todoist:** Palette = Today + overdue. Placing/moving/resizing **writes back** the task's due datetime + duration. Respect an existing Todoist duration; otherwise default **30 min**.
- **Google Calendar:** **OAuth** (PKCE, read-only). All calendars by default, with **deselect in settings**. Events auto-placed at real times/durations and **movable locally** (never written back to Google).
- **Persistence:** **Date archive** — each day saved by ISO date in localStorage, reopenable/reprintable; plus backup export/import JSON.
- **Print:** Browser print → Save as PDF (Ctrl+P / Print button). WYSIWYG using the same DOM.
- **Render/manipulation approach:** **A** — custom grid as single source of truth; print reuses the same DOM.

## Architecture

Module boundaries, each independently testable:

- `core/time` — pure time math: minutes ↔ hour×15-min slot, snapping, overlap and adjacency tests. No UI. Heavily tested.
- `core/colors` — vibrant-palette greedy graph coloring. Pure: blocks in → color map out. Skeleton colors are fixed constraints; task blocks recolored so no touching pair matches.
- `core/model` — types and `DayDoc` operations (add/move/resize/delete block, load skeleton). Pure.
- `store` — Zustand store wiring `core/model` to UI and autosaving via `persistence`.
- `persistence` — localStorage by date key; backup export/import JSON; quota guards.
- `integrations/todoist` — fetch Today+overdue; write back due/duration. Behind an interface.
- `integrations/gcal` — OAuth PKCE via Google Identity Services; list calendars; fetch events. Behind an interface.
- `ui/grid` — planner (CSS grid + absolutely-positioned blocks), editor chrome (palette sidebar, toolbar, settings).
- `ui/print` — print stylesheet and `@page` rules; reuses the grid DOM.

## Data model

```
DayDoc {
  date: "2026-06-03"          // ISO date; archive key
  startHour: 6, endHour: 23   // configurable range
  title: "Timeboxing"
  quote: string
  blocks: Block[]
}

Block {
  id: string
  label: string
  startMin, endMin: number     // minutes from midnight, multiples of 15
  colStart: 0..3, colSpan: 1..4 // horizontal sub-range of the 4 columns
  color: string                // hex
  source: "skeleton" | "todoist" | "calendar" | "manual"
  sourceId?: string            // todoist task id / gcal event id (write-back, dedupe)
  locked?: boolean
}

Settings {                     // global, not per-day
  skeleton: Block[]            // default fixed blocks for new days
  categories: {name,color}[]   // 6.0 palette for skeleton
  taskPalette: string[]        // vibrant colors for todoist task blocks
  deselectedCalendars: string[]
  todoistToken?: string
  googleClientId?: string
}
```

Blocks are free rectangles on a continuous timeline (`startMin`/`endMin` vertical, `colStart`/`colSpan` horizontal) — not locked to whole-hour rows — which is what enables the 6.0 side-by-side look (e.g. a 7:00→8:30 block occupying only the left ¾).

## Editor UI

Editor chrome (hidden when printing): a toolbar (date navigation, Load skeleton, Print), a left palette sidebar of draggable Todoist Today+overdue chips, a settings gear (tokens, skeleton editor, calendar deselect, hour range, quote), and the planner — the real A4 page rendered on screen as the print target.

### Interactions

- **Drag Todoist chip → grid:** drops as a 30-min block (or its Todoist duration), snapped to nearest hour×15-min cell in the column-lane under the cursor; auto vibrant color; writes back to Todoist.
- **Move:** drag body; snaps 15 min vertically, to columns horizontally.
- **Resize:** drag top/bottom edge (time) or left/right edge (columns). Min 15 min × 1 column.
- **Edit label:** double-click. **Delete:** select + Delete. **Recolor:** swatch on selection.
- **Calendar events:** auto-appear on date load; refresh button re-fetches; movable locally.
- **Overlap allowed** (side-by-side is intended); color pass keeps touching blocks distinct.

### Color algorithm

Build an adjacency graph: two blocks are "touching" if their rectangles share an edge or overlap. Greedily assign each task block the first palette color not used by any touching neighbor; skeleton blocks contribute their fixed colors as constraints but are not recolored. Re-run on add/move/resize. If a node exhausts the palette, pick the least-used nearby color.

### Connector dots

When a block's label sits against an edge, render leader dots (● ● ●) across the remaining width toward it, matching 6.0. Implemented as a visual polish pass *after* core editing works, so it cannot destabilize the editor.

## Integrations

### Todoist
- Auth: personal API token in settings, stored in localStorage. No OAuth.
- Read: Today + overdue via REST → palette chips (project color shown only as a reference dot; block color still auto-assigned).
- Write-back: on drop/move/resize, PATCH due datetime + duration. Debounced. Failure → non-blocking toast; block stays placed locally (never lost).

### Google Calendar
- Auth: OAuth 2.0 PKCE via Google Identity Services, scope `calendar.readonly`. User creates a free Google Cloud OAuth client once; README documents exact steps.
- Fetch: list all calendars, drop deselected ones, pull events for the open date, auto-place at real times/durations. Manual refresh. Token refresh handled; on expiry, re-consent prompt.
- Read-only to Google; local moves never sync back.

## Print

Print stylesheet hides palette/toolbar/settings, sets `@page { size: A4; margin: … }`, renders the planner at exact A4 metrics. Fonts embedded via `@font-face` (close matches to 6.0: bold typewriter title, serif body), fine-tunable. Print button calls `window.print()`. WYSIWYG — same DOM as the editor.

## Persistence

Each `DayDoc` under `day:YYYY-MM-DD` in localStorage; autosave on change. Settings under `settings`. Backup: export-all / import-all `.json`. A new day with no stored doc clones the current skeleton.

## Error handling

Integrations fail soft: the editor always works offline with manual blocks. Network/auth errors become dismissible toasts — never crashes, never data loss. localStorage writes wrapped with quota guards.

## Testing

Vitest unit tests concentrated on the pure cores:
- `core/time` — snapping, overlap, adjacency edge cases.
- `core/colors` — no two touching blocks alike across tricky layouts.
- `core/model` — add/move/resize/delete invariants.

Integrations tested against mocked HTTP. Light component tests for drag/resize via Testing Library. Brittle logic (time math, coloring) gets the heaviest coverage.

## Out of scope (v1)

- Named per-weekday templates (single editable skeleton only).
- Sub-15-minute snapping.
- Two-way Google Calendar sync.
- Multi-day / week view (one day per page).
