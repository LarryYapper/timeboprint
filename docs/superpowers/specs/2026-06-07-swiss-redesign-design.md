# TimeboPrint — Swiss-Minimal Visual Refresh (Design)

**Date:** 2026-06-07
**Status:** Approved for planning
**Scope:** Both surfaces — the on-screen editing UI (`.no-print`) and the printed A4 planner (`.page`).
**Direction:** Modern minimal / Swiss. Functional block color **retained but modernized**.

## Goal

Replace the current "paper-template" styling (Georgia serif, monospace title box, dotted
date line, heavy 2px frames) with a clean Swiss-minimal system: one sans typeface, a real
type scale, a monochrome ink palette with a single screen accent, hairline rules, and flat
color-coded blocks. The change is **visual only** — no behavior, markup-contract, or
print-capability changes.

## Hard constraints (must not break)

- **Print fidelity:** the printed sheet stays **A4 and fits one page**; `print.css` keeps
  hiding `.no-print`.
- **Barcodes untouched:** `core/barcode.ts` geometry (X-dimension `0.25mm`, `LEGEND_BAR_MM
  9`, quiet zone) is unchanged so codes stay laser-scannable. The `<Barcode>` SVG is not
  restyled beyond its container.
- **No renames of code/test contract hooks:** class names the logic and tests depend on
  stay: `.page`, `.grid`, `.blocks`, `.tray`, `.tray__chip`, `.tray__discard`, `.legend`,
  `.toolbar`, `.no-print`. Accessible names/labels the tests query stay:
  `Todoist API token`, `Excluded Todoist projects`, `Start hour`, `End hour`, `Dismiss`,
  `Previous day`, `Next day`, button text `Add block`/`Delete`/`Print`/`Close`, `Importing…`,
  `↻ Todoist`, and `Discard <label>`.
- **No behavior changes:** drag-to-grid, import, recolor, persistence all keep working.

## Design tokens

Introduce a single tokens layer as CSS custom properties on `:root`, in a new
`src/ui/tokens.css` imported once (via `main.tsx` or `App`). Values:

```css
:root {
  --font-sans: 'Inter', 'Helvetica Neue', Arial, system-ui, sans-serif;
  /* type scale */
  --fs-display: 26px;   /* page title */
  --fs-section: 13px;   /* dialog/section headings, body-large */
  --fs-body: 12.5px;    /* default UI text, block labels */
  --fs-micro: 10.5px;   /* column heads, legend, ref tags, eyebrow labels */
  --tracking-caps: 0.14em;
  /* ink + paper */
  --ink: #111111;
  --ink-2: #5a5a5a;
  --ink-3: #9a9a9a;
  --paper: #ffffff;
  --desk: #f4f4f5;      /* screen background behind the sheet */
  --line: #e4e4e4;      /* hairlines */
  --line-frame: #111111;/* outer grid frame */
  --line-quarter: #efefef; /* quarter-hour columns */
  /* interaction (screen only) */
  --accent: #2563eb;
  --accent-contrast: #ffffff;
  --radius: 6px;
  --shadow-sheet: 0 1px 3px rgba(0,0,0,.08), 0 8px 24px rgba(0,0,0,.06);
}
```

No web-font download (offline/print-safe): the stack uses Inter if the OS has it, else
Helvetica/Arial. Body/base font set to `--font-sans` (replaces the global Georgia serif).

## On-screen UI (`.no-print`)

Convert the current inline styles in `Toolbar`, `Tray`, and `SettingsDialog` to CSS classes
so the system is consistent. New screen styles live in `src/ui/ui.css` (or appended to
`planner.css`); inline `style={...}` is removed where a class replaces it.

- **Button system** — `.btn` (font-sans, `--fs-body`, padding `6px 10px`, `1px solid
  --line`, `--paper` bg, `--radius`, hover bg `#f0f0f1`, `:disabled` opacity .5,
  `cursor:pointer`), `.btn--primary` (accent bg, white text, no border), `.btn--icon`
  (square, for ◀ ▶ ✕). Applied to all toolbar/dialog buttons.
- **Toolbar** — `.toolbar`: `--paper` bg, `border-bottom:1px solid --line`, `padding:8px
  12px`, `gap:8px`, `align-items:center`, sticky top on screen. The `<input type="date">`
  gets `.input` styling. Visual grouping via a small `flex:1` spacer between left controls
  and right-side Print/Settings/↻ Todoist. `Importing…` set in `--ink-2` `--fs-micro`; the
  error banner restyled (accent-free, neutral surface `#fbeae9`, `--ink` text, role
  unchanged).
- **Tray** — `.tray` on `--desk` with top hairline; `.tray__title` uppercase `--fs-micro`
  `--ink-3` `letter-spacing:--tracking-caps` (text content unchanged); `.tray__chip` flat
  pill (`1px solid --line`, `border-radius:999px`, `padding:4px 10px`, `--paper`,
  `cursor:grab`); `.tray__discard` `--ink-3`, hover `--ink`.
- **Settings dialog** — `.dialog` backdrop (`rgba(0,0,0,.4)`), `.dialog__card` (`--paper`,
  `max-width:460px`, `border-radius:10px`, `padding:20px`, `--shadow-sheet`). Fields become
  `.field` rows (label block + `.input`), grouped under small uppercase `.dialog__heading`s:
  *Planner* (start/end hour, title, quote), *Todoist* (token, excluded projects), *Backup*
  (export/import). Add a **"Restore default colours"** button in a *Colours* group (see
  Palette section). Buttons use `.btn`/`.btn--primary`.
- **Sheet on screen** — `.page` gets `box-shadow: --shadow-sheet` and stays centered on the
  `--desk` background; the shadow is suppressed under `@media print`.

## Printed planner page (`.page`)

- **Header** — `.page__title`: uppercase, `font-weight:700`, `--fs-display`,
  `letter-spacing:--tracking-caps`, centered; the bordered monospace box is removed. A new
  `.page__rule` (1px `--ink` full-width) sits under the header. `.page__date`: right-aligned
  row, `--fs-micro` uppercase label + value on a hairline underline (replaces the dotted
  `………… 2026`); keeps showing the year as today. `.page__quote`: `--fs-micro`, `--ink-2`,
  centered, italic kept but de-emphasized.
- **Column header** — `.colhead`: `--fs-micro`, uppercase, `--ink-3`.
- **Grid** — `.grid` outer frame `1px solid --line-frame` (was 2px); `.grid__row`
  `border-bottom:1px solid --line`; `.grid__hour` `--ink-2`, `font-weight:500`,
  `--font-sans`; quarter-hour columns use `--line-quarter` (solid) and the mid lines a
  lighter dotted. Row height unchanged (`--row-h:34px`) to preserve A4 fit.
- **Blocks** (`BlockView`) — flat fills (existing per-block `color`), **no outline** except
  selection (`outline:2px solid --ink` when selected); label `--font-sans`, `--fs-body`,
  not italic, `--ink` or auto-contrast; the `#n` ref tag `--fs-micro`, `font-weight:700`.
  BlockView's inline styles are updated accordingly (no logic change).
- **Legend** — `.legend__title` uppercase `--fs-micro` `--ink-3` tracked (text unchanged);
  `.legend__row` aligned; `.legend__n` `--ink-2`. Barcode SVG unchanged.

## Palette (functional color, modernized)

- Retune `TASK_PALETTE` and the skeleton `CATEGORY` colors in `src/constants.ts` to a
  harmonized, slightly calmer set that stays clearly distinct (and distinguishable when
  printed). Exact hexes chosen during implementation; requirement: each task-palette colour
  remains visually separable from its neighbours (the recolor algorithm relies on distinct
  entries) and from the muted skeleton colours.
- **Persistence caveat:** `settings.skeleton`, `settings.categories`, and
  `settings.taskPalette` are persisted, so constant changes only reach **new installs**. To
  let the existing user adopt the new palette without losing other settings, add a
  **"Restore default colours"** action in Settings that calls `updateSettings({ skeleton:
  DEFAULT_SETTINGS.skeleton, categories: DEFAULT_SETTINGS.categories, taskPalette:
  DEFAULT_SETTINGS.taskPalette })`. (Re-opening the day re-clones the skeleton; existing
  saved days keep their stored colours by design.)

## Files

- **Create:** `src/ui/tokens.css` (custom properties), imported once.
- **Modify:** `src/ui/planner.css` (grid/header/legend/tray + screen sheet shadow),
  `src/ui/print.css` (suppress screen-only shadow; confirm hairline frame prints),
  `src/ui/Toolbar.tsx` (classes + `.btn`), `src/ui/Tray.tsx` (classes), `src/ui/
  SettingsDialog.tsx` (modal/field classes + Restore-colours button), `src/ui/BlockView.tsx`
  (label/ref styling), `src/main.tsx` or `src/App.tsx` (import tokens.css), `src/
  constants.ts` (retuned palettes).
- A small shared `src/ui/ui.css` for `.btn`/`.input`/`.dialog` is acceptable instead of
  growing `planner.css`; the plan picks one location.

## Testing

- **Unit (existing 85 must stay green):** all behavior/label/role queries are preserved, so
  no test should need changing. If any test asserts an inline style value, update it to the
  new class-based equivalent (none currently do — they assert text/roles/labels/classes like
  `.no-print`, `.tray`, `.blocks`, `.legend svg`).
- **New unit:** SettingsDialog "Restore default colours" button resets
  `settings.taskPalette` to `DEFAULT_SETTINGS.taskPalette`.
- **Visual verification (manual, real browser):** re-run the playwright-core + system-Chrome
  harness ([[browser-e2e-recipe]]) to capture before/after screenshots of (a) the editing UI
  and (b) `emulateMedia('print')`, confirming the 14 E2E checks still pass and the sheet
  still fits A4 with scannable barcodes.

## Out of scope

- Dark mode; theming/customisable accent; web-font bundling; animation/transitions beyond
  simple hovers; restructuring component logic; changing the skeleton's labels or schedule;
  any change to barcode geometry or import behavior.
