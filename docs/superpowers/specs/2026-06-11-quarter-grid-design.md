# Quarter-Grid + Tray/Exclusion Fixes — Design

**Date:** 2026-06-11
**Status:** Approved (visual companion)

Reworks the planner grid into a paper-style 15-minute quarter grid with vertical
stacking for overlaps, plus three fixes: a Todoist-delete control, emoji-insensitive
project exclusion, and serif hour numerals.

---

## 1. Grid model — quarter-grid with stacking

**Time is the only positioning axis.** A block is `startMin`/`endMin`. The old
`colStart/colSpan` "lanes" are **retired from rendering** — they stay in the data type
(set to full-width) so `model.ts`, `colors.ts`, `time.ts`, and `barcode.ts` are
undisturbed, but they no longer affect layout.

**New pure helper `core/layout.ts`:**
- `layoutDay(blocks, startHour, endHour): Segment[]` — splits each block into one
  segment per hour-row it touches. A segment carries the **quarter-column** span
  (`:00/:15/:30/:45`) for that hour's slice of the block's time range, so 7:00–8:30 =
  full row 7 + half of row 8.
- Within each row, segments overlapping in quarters are assigned **stacked sub-lanes**
  (greedy interval colouring); `laneCount` = the row's max concurrency, so the row
  height splits evenly. Non-overlapping (sequential) tasks keep full row height.
- `Segment = { blockId, rowIndex, leftPct, widthPct, lane, laneCount, isFirst, isLast }`.
- `minutesFromPoint(x, y, gridRect, startHour, rowH): number` — maps a pointer to a
  15-min-snapped absolute minute (row→hour, x→quarter). Shared by drag/resize/drop.

Both helpers are unit-tested without a DOM.

## 2. Interaction (time-based)

- **Move:** drag the block body → `move(id, { startMin: minutesFromPoint(...), colStart: 0 })`; duration preserved.
- **Resize:** a **trailing-edge** handle sets `endMin`; a **leading-edge** handle sets `startMin` (existing `resizeBlock` enforces a 15-min minimum). The old left/right column handles are removed.
- **Drop from tray:** same `minutesFromPoint` mapping.

`BlockView` renders its block's segments (from `layoutDay`, computed once in `Planner`):
each segment is an absolutely-positioned cell; the label renders on `isFirst`, the
trailing handle on `isLast`. Clicking any segment selects the whole block; all its
segments show the selection outline.

## 3. Tray — ✕ stays local, new delete icon

Each unscheduled chip gets two controls:
- **✕** — unchanged `discardFromTray` (removes from this sheet only; may return on next import).
- **🗑 (new)** — `deleteFromTodoist(id)`: calls Todoist `DELETE /api/v1/tasks/{sourceId}`,
  and on success removes the chip. Shown only for `source === 'todoist'` chips with a
  `sourceId` when a token is set. Failures surface in the existing toolbar error bar.

New `integrations/todoist.ts → deleteTask(token, id)` (204 expected; maps errors to `TodoistError`).
New store action `deleteFromTodoist(id)`.

## 4. 🔄 Zvykovník exclusion fix

`selectImportableTasks` matching becomes **emoji/symbol/punctuation-insensitive substring**
(case-insensitive): normalize both the project name and the excluded entry to
letters/numbers/spaces, then keep the task only if the project's normalized name
**contains** a normalized entry. `Zvykovník` then excludes `🔄 Zvykovník`.

## 5. Type & visuals

- **Serif (Georgia) hour numerals**; Inter for block labels and the `:00/:15/:30/:45` header.
- Hairline quarter columns, walnut frame, tightened spacing. Title + quote stay serif.

## 6. Testing
- `layoutDay` (segments, partial widths, stacking lanes), `minutesFromPoint`, the
  normalized exclusion matcher, `deleteTask` (mocked fetch) + `deleteFromTodoist` store
  action — all TDD. Existing barcode/colors/model tests stay green (no signature changes).

## Files touched
- New: `core/layout.ts` (+ test).
- `integrations/todoist.ts` (+ test), `store/usePlanner.ts` (+ test), `ui/Tray.tsx` (+ test) — delete control.
- `core/todoistImport.ts` (+ test) — exclusion normalisation.
- `ui/BlockView.tsx`, `ui/Planner.tsx`, `ui/planner.css`, `ui/tokens.css` — quarter grid + type.

## Out of scope (YAGNI)
- Removing `colStart/colSpan` from the data model. Delete control on grid blocks (tray only).
  Undo for Todoist delete. Per-row variable strip heights.
