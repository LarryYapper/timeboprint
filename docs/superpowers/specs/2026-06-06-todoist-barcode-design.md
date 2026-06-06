# TimeboPrint — Barcodes on Todoist Blocks (Design)

**Date:** 2026-06-06
**Status:** Implemented
**Revision (2026-06-06, post-review):** Placement changed from *hybrid* to **legend-only**.
A laser-reliable Code 128 of a ~16-char id is ~58mm × ~9mm (ISO 15416); inline barcodes
on small/medium blocks fell below the height needed for dependable first-pass reads.
Rendering every barcode full-size in the legend (keyed by a `#n` tag on each block)
gives the best scannability, a cleaner grid, and a single rendering path. Sections below
describing inline placement / `fitsInline` / `partition` are superseded by this note; the
implementation uses `numberTodoistTasks()` and renders all barcodes in the legend.
**Depends on:** existing `core/model` (`Block.source`, `Block.sourceId`), `ui/Planner`, `ui/BlockView`, `ui/planner.css`, `ui/print.css`.
**Sibling spec (future, separate):** Todoist *import* (fetch tasks → blocks). Not part of this spec.

## Goal

A printed planner block that represents a Todoist task carries a **scannable Code 128
barcode encoding the raw Todoist task ID**, so a standalone handheld-laser-scanner app can
read the ID off the paper. The block itself does the carrying; where the block is too small
to hold a laser-readable barcode, the barcode falls back to a legend on the same printed page.

## Context & constraints

- **Which blocks:** only `source === 'todoist'` with a non-empty `sourceId`. Skeleton,
  manual, and (future) calendar blocks get no barcode.
- **Payload:** the raw `sourceId` string, nothing else (no URL, no prefix). The user's
  standalone app interprets it.
- **Symbology:** **Code 128** (set B / auto). Todoist IDs are ~16-char mixed-case
  alphanumeric (e.g. `6X7rfFVPjhvv84XG`); only Code 128 among common 1D symbologies encodes
  that compactly. EAN/UPC (numeric) and Code 39 (no lowercase) are unsuitable.
- **Reader:** handheld **laser** scanner — the strict case. Needs the full barcode width in a
  clean horizontal run, generous quiet zones, and a real minimum bar (X) width. Width is the
  binding constraint.
- **Data source today:** none. Todoist import is a separate future spec, so nothing creates a
  real todoist block in the running app yet. This feature is therefore **verified by automated
  tests** against synthetic todoist blocks; it activates visibly in-app once import lands.

## The physical problem

A laser-readable Code 128 of a 16-char ID is about **55–58 mm wide × ~6 mm tall** plus quiet
zones. A single grid column is only ~45 mm wide. So a barcode fits *on* a block only when the
block spans **≥ 2 columns** and is tall enough. Narrow or short todoist blocks cannot hold one.

**Resolution — hybrid placement:**
- **Inline** on the block (bottom edge, under the label) when it fits.
- Otherwise the block shows a small **reference tag `#n`**, and the full-size barcode is listed
  in a **legend** below the grid: `#n   <label>   ▌▌║▌║▌▌║`.

The legend is part of the printed page (you scan the printout), not a screen-only affordance.

## Architecture

### 1. `core/barcode.ts` — pure sizing logic (no UI, fully unit-tested)

Geometry constants (defaults, tunable in one place):

| Constant | Default | Meaning |
|---|---|---|
| `X_DIM_MM` | `0.25` | narrowest bar width (laser-reliable) |
| `QUIET_MODULES` | `10` | quiet zone each side, in modules |
| `MIN_INLINE_BAR_MM` | `5` | minimum inline barcode bar height |
| `LABEL_LINE_MM` | `3` | space reserved for the label above an inline barcode |
| `LEGEND_BAR_MM` | `9` | barcode height in the legend |
| `MM_PER_COLUMN` | `45.25` | derived: (190 mm content − ~9 mm label col) / 4 |
| `MM_PER_MIN` | `0.15` | derived: 34 px row ≈ 9 mm/hour ÷ 60 |

Functions:
- `code128ModuleCount(value: string): number` — conservative set-B upper bound
  `11 * value.length + 35`, **excluding** quiet zones. (Using set B as the upper bound means
  anything we choose to render inline is guaranteed wide enough even though JsBarcode's auto
  mode may pack digit runs tighter.)
- `requiredWidthMm(value: string): number` — `(code128ModuleCount(value) + 2 * QUIET_MODULES) * X_DIM_MM`.
- `fitsInline(value: string, block: { colSpan: number; durationMin: number }): boolean` —
  `innerWidthMm(colSpan) >= requiredWidthMm(value)` **and**
  `innerHeightMm(durationMin) >= LABEL_LINE_MM + MIN_INLINE_BAR_MM`.
- `partition(blocks: Block[]): { inline: Set<string>; legend: { id: string; n: number }[] }`
  — for todoist blocks with a `sourceId`: inline ones go to `inline`; the rest get sequential
  `#n` numbers ordered by `startMin` (then `colStart`). Non-todoist / no-sourceId blocks are
  ignored.

### 2. `ui/Barcode.tsx` — render component

`{ value: string; heightMm: number }` → an inline `<svg>` produced by **JsBarcode**
(`format: 'CODE128'`, `displayValue: false`, width = `X_DIM_MM` converted to px, height from
`heightMm`, `margin` = quiet zone). SVG so it stays crisp at print DPI.

### 3. `ui/BlockView.tsx` — inline placement (modify)

`BlockView` gains two optional props, computed by `Planner` from `partition` and passed down:
`barcodeInline?: boolean` and `refNumber?: number`. For a todoist block with `sourceId`: if
`barcodeInline`, render `<Barcode>` pinned to the block's bottom under the label; else render the
`#refNumber` tag in a corner. No change for non-todoist blocks.

### 4. `ui/Planner.tsx` + `ui/Legend.tsx` — legend (modify / add)

`Planner` computes `partition(doc.blocks)` once, passes the `inline` set / `#n` map to blocks,
and renders `<Legend>` after the grid. `Legend` lists each overflow entry as
`#n  <label>  <Barcode heightMm={LEGEND_BAR_MM}>`. If there are no overflow entries the legend
renders nothing.

### 5. CSS (`planner.css` / `print.css`)

- Inline barcode: absolutely positioned at block bottom, white background strip behind the bars
  so the colored block doesn't reduce contrast (laser needs high contrast). Quiet zone via
  JsBarcode `margin` + the white strip padding.
- Legend: simple flowed list under `.grid`, printed (not `.no-print`). Black on white.
- Existing global `print-color-adjust: exact` already forces bars to print.

## Data flow

`doc.blocks` → `partition()` (pure) → { inline set, legend list } → `Planner` distributes to
`BlockView` (inline barcode or `#n`) and `Legend` (overflow barcodes). The barcode value is
always `block.sourceId`. No store/model/persistence changes — this is a render-time concern.

## Error handling / edge cases

- **No `sourceId`** on a todoist block → no barcode, no `#n` (treated as not-a-task).
- **Very long IDs** → larger `requiredWidthMm` → more likely to land in the legend; legend bars
  are full-width so they still scan.
- **Many overflow tasks** → legend may exceed one A4 page. Accepted for v1; documented limit.
- **JsBarcode under jsdom:** if it can't render in the test environment, the encoder is isolated
  in `ui/Barcode.tsx` behind a trivial seam so the *pure* logic (`core/barcode.ts`, `partition`)
  remains fully tested and component tests assert structure (svg present / `#n` present / legend
  membership) rather than pixel output.

## Testing

**Pure (`core/barcode.test.ts`):**
- `code128ModuleCount` matches `11n + 35`.
- `requiredWidthMm` grows with length; ~16-char value ≈ 55–58 mm.
- `fitsInline`: a wide (≥2 col) + long-enough (≥~60 min) block fits; a 1-col block does not; a
  very short block does not.
- `partition`: todoist+sourceId blocks split correctly; `#n` numbering is start-time ordered and
  stable; non-todoist/no-sourceId blocks excluded.

**Component (`ui/` tests):**
- A todoist block sized to fit renders an `<svg>` (barcode) and no `#n`.
- A todoist block too small renders a `#n` tag and the `Legend` lists that `#n` + label + svg.
- A non-todoist block renders neither.

## Out of scope (explicit)

Todoist import/auth/fetch (separate spec); QR/2D codes; write-back to Todoist; a settings toggle
or per-task barcode options; configurable X-dimension UI; an in-app way to author todoist blocks
(deferred with import — verification here is via tests).
