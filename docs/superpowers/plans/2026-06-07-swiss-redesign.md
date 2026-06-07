# Swiss-Minimal Visual Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This is a **visual** change — most tasks are verified by "build is clean + existing tests stay green + a screenshot looks right", not by new unit tests. Only Task 5 adds a real TDD unit test.

**Goal:** Restyle both surfaces (on-screen editing UI and the printed A4 sheet) into a clean Swiss-minimal system — one sans typeface, a real type scale, monochrome ink + one screen accent, hairline rules, flat color-coded blocks — with zero behavior/markup-contract/print-capability changes.

**Architecture:** A shared CSS token layer (`tokens.css`) drives a slim global base (`index.css` rewritten), a shared component stylesheet (`ui.css`: `.btn`/`.input`/`.dialog`/`.field`), and the refactored `planner.css`. Components keep their markup and class hooks; inline styles are converted to classes. One small logic addition: a "Restore default colours" Settings button.

**Tech Stack:** React + TypeScript, plain CSS (custom properties), Vitest + Testing Library, Vite.

**Reference spec:** `docs/superpowers/specs/2026-06-07-swiss-redesign-design.md`

**Conventions / guardrails:**
- Run a single test file: `npm test -- --run <path>` (from `timeboprint/`). Whole suite: `npm test -- --run`. Build: `npm run build`.
- **Do not rename** these class hooks (logic/tests depend on them): `.page`, `.grid`, `.grid__row`, `.grid__hour`, `.grid__cells`, `.blocks`, `.tray`, `.tray__chip`, `.tray__discard`, `.legend`, `.toolbar`, `.no-print`.
- **Do not change** any accessible name / button text / label the tests query (see spec "Hard constraints").
- **Do not touch** `core/barcode.ts` or the `<Barcode>` SVG geometry.
- Baseline is 85 unit tests passing and a clean build; every task must keep that true.

---

### Task 1: Token layer + slim global base

**Files:**
- Create: `timeboprint/src/ui/tokens.css`
- Rewrite: `timeboprint/src/index.css`
- Modify: `timeboprint/src/main.tsx`

- [ ] **Step 1: Create the token layer**

Create `timeboprint/src/ui/tokens.css`:

```css
:root {
  --font-sans: 'Inter', 'Helvetica Neue', Arial, system-ui, sans-serif;

  --fs-display: 26px;
  --fs-section: 13px;
  --fs-body: 12.5px;
  --fs-micro: 10.5px;
  --tracking-caps: 0.14em;

  --ink: #111111;
  --ink-2: #5a5a5a;
  --ink-3: #9a9a9a;
  --paper: #ffffff;
  --desk: #f4f4f5;
  --line: #e4e4e4;
  --line-frame: #111111;
  --line-quarter: #efefef;

  --accent: #2563eb;
  --accent-contrast: #ffffff;
  --radius: 6px;
  --shadow-sheet: 0 1px 3px rgba(0,0,0,.08), 0 8px 24px rgba(0,0,0,.06);
}
```

- [ ] **Step 2: Replace the Vite-starter globals**

Overwrite `timeboprint/src/index.css` entirely with a minimal, intentional base (removes the dark-mode scheme, purple accent, 18px size, and the constrained `#root`):

```css
* { box-sizing: border-box; }

html { color-scheme: light; }

body {
  margin: 0;
  font-family: var(--font-sans);
  font-size: var(--fs-body);
  color: var(--ink);
  background: var(--desk);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
}

#root { width: 100%; min-height: 100vh; }

button { font-family: inherit; }
```

- [ ] **Step 3: Import the token layer first**

In `timeboprint/src/main.tsx`, add the tokens import **above** `index.css` so variables exist before any stylesheet uses them:

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/tokens.css'
import './index.css'
import './ui/print.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

- [ ] **Step 4: Verify build + tests**

Run: `npm run build`
Expected: clean (no TS/Vite errors).
Run: `npm test -- --run`
Expected: 85 passed (no behavior changed).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/ui/tokens.css timeboprint/src/index.css timeboprint/src/main.tsx
git commit -m "style(ui): swiss design tokens + slim global base"
```

---

### Task 2: Shared component classes (`.btn`, `.input`, `.dialog`, `.field`)

**Files:**
- Create: `timeboprint/src/ui/ui.css`
- Modify: `timeboprint/src/main.tsx`

- [ ] **Step 1: Create the shared component stylesheet**

Create `timeboprint/src/ui/ui.css`:

```css
/* Buttons */
.btn {
  font: 500 var(--fs-body)/1 var(--font-sans);
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 6px 10px;
  cursor: pointer;
}
.btn:hover:not(:disabled) { background: #f0f0f1; }
.btn:disabled { opacity: .45; cursor: default; }
.btn--primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); }
.btn--primary:hover:not(:disabled) { filter: brightness(.95); background: var(--accent); }
.btn--icon { padding: 6px 8px; min-width: 30px; }
.btn--ghost { border-color: transparent; background: transparent; }
.btn--ghost:hover:not(:disabled) { background: #ededee; }

/* Inputs */
.input {
  font: var(--fs-body)/1.2 var(--font-sans);
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 5px 8px;
}
.input:focus-visible { outline: 2px solid var(--accent); outline-offset: 0; }

/* Dialog */
.dialog { position: fixed; inset: 0; background: rgba(0,0,0,.4);
  display: flex; align-items: flex-start; justify-content: center; }
.dialog__card { background: var(--paper); width: 460px; max-width: calc(100vw - 32px);
  margin-top: 48px; padding: 20px 22px; border-radius: 10px; box-shadow: var(--shadow-sheet);
  max-height: calc(100vh - 96px); overflow: auto; }
.dialog__card h3 { margin: 0 0 12px; font-size: var(--fs-section); font-weight: 700;
  text-transform: uppercase; letter-spacing: var(--tracking-caps); }
.dialog__heading { font-size: var(--fs-micro); text-transform: uppercase;
  letter-spacing: var(--tracking-caps); color: var(--ink-3); margin: 16px 0 8px; }
.dialog__hint { font-size: var(--fs-micro); color: var(--ink-2); margin-top: 4px; }

/* Field rows */
.field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
.field label, .field > span.field__label { font-size: var(--fs-micro); color: var(--ink-2); }
.field--row { flex-direction: row; align-items: center; gap: 8px; }
```

- [ ] **Step 2: Import it globally**

In `timeboprint/src/main.tsx`, add `import './ui/ui.css'` after `./index.css`:

```tsx
import './ui/tokens.css'
import './index.css'
import './ui/ui.css'
import './ui/print.css'
```

- [ ] **Step 3: Verify build**

Run: `npm run build`
Expected: clean.
Run: `npm test -- --run`
Expected: 85 passed.

- [ ] **Step 4: Commit**

```bash
git add timeboprint/src/ui/ui.css timeboprint/src/main.tsx
git commit -m "style(ui): shared button/input/dialog/field classes"
```

---

### Task 3: Toolbar → class-based, Swiss styling

**Files:**
- Modify: `timeboprint/src/ui/Toolbar.tsx`
- Test: `timeboprint/src/ui/Toolbar.test.tsx` (must stay green; no edits expected)

- [ ] **Step 1: Convert inline styles to classes**

Replace the `return (...)` block in `timeboprint/src/ui/Toolbar.tsx` with (keeps every handler, name, and text identical; only styling changes):

```tsx
  return (
    <>
      <div className="toolbar no-print">
        <button className="btn btn--icon" aria-label="Previous day" onClick={() => openDate(addDays(doc.date, -1))}>◀</button>
        <input className="input" type="date" value={doc.date} onChange={(e) => openDate(e.target.value)} />
        <button className="btn btn--icon" aria-label="Next day" onClick={() => openDate(addDays(doc.date, 1))}>▶</button>
        <button className="btn" onClick={() => addManualBlock({ startMin: doc.startHour * 60, colStart: 0 })}>Add block</button>
        <button className="btn" disabled={!selectedId} onClick={() => selectedId && remove(selectedId)}>Delete</button>
        <span className="toolbar__spacer" />
        {todoistToken && (
          <button className="btn" onClick={refreshImport} disabled={importing}>↻ Todoist</button>
        )}
        {importing && <span className="toolbar__status">Importing…</span>}
        <button className="btn btn--primary" onClick={() => window.print()}>Print</button>
        {onOpenSettings && <button className="btn" onClick={onOpenSettings}>⚙ Settings</button>}
      </div>
      {importError && (
        <div className="no-print toolbar__error" role="alert">
          <span>{importError}</span>
          <button className="btn--icon btn--ghost" aria-label="Dismiss" onClick={dismissImportError}>✕</button>
        </div>
      )}
    </>
  );
```

- [ ] **Step 2: Add the toolbar-specific CSS**

Append to `timeboprint/src/ui/ui.css`:

```css
.toolbar { position: sticky; top: 0; z-index: 5; display: flex; gap: 8px; align-items: center;
  padding: 8px 12px; background: var(--paper); border-bottom: 1px solid var(--line); }
.toolbar__spacer { flex: 1; }
.toolbar__status { font-size: var(--fs-micro); color: var(--ink-2); }
.toolbar__error { display: flex; gap: 8px; align-items: center; padding: 6px 12px;
  background: #fbeae9; color: #611a15; font-size: var(--fs-micro); }
```

- [ ] **Step 3: Verify**

Run: `npm test -- --run src/ui/Toolbar.test.tsx`
Expected: 6 passed (roles/text/labels unchanged).

- [ ] **Step 4: Commit**

```bash
git add timeboprint/src/ui/Toolbar.tsx timeboprint/src/ui/ui.css
git commit -m "style(ui): swiss toolbar"
```

---

### Task 4: Tray — refine styling (CSS only)

**Files:**
- Modify: `timeboprint/src/ui/planner.css` (the existing `.tray*` rules)
- Test: `timeboprint/src/ui/Tray.test.tsx` (must stay green; no edits)

`Tray.tsx` already uses classes, so no JSX change is needed.

- [ ] **Step 1: Replace the existing `.tray*` block in `planner.css`**

In `timeboprint/src/ui/planner.css`, replace the current tray rules (the block starting `.tray { margin: 8px auto 0; ...` through `.tray__discard { ... }`) with:

```css
.tray { margin: 0 auto; max-width: 210mm; padding: 10px 10mm 16px; }
.tray__title { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: var(--tracking-caps);
  color: var(--ink-3); margin-bottom: 8px; }
.tray__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tray__chip { display: inline-flex; align-items: center; gap: 8px; padding: 5px 6px 5px 12px;
  border: 1px solid var(--line); border-radius: 999px; background: var(--paper);
  cursor: grab; font-size: var(--fs-body); color: var(--ink); }
.tray__chip:hover { border-color: var(--ink-3); }
.tray__discard { border: none; background: transparent; cursor: pointer; font-size: var(--fs-micro);
  line-height: 1; padding: 2px 4px; border-radius: 999px; color: var(--ink-3); }
.tray__discard:hover { color: var(--ink); background: #ededee; }
```

- [ ] **Step 2: Verify**

Run: `npm test -- --run src/ui/Tray.test.tsx`
Expected: 4 passed.

- [ ] **Step 3: Commit**

```bash
git add timeboprint/src/ui/planner.css
git commit -m "style(ui): swiss tray chips"
```

---

### Task 5: Settings dialog — modal styling + "Restore default colours" (TDD)

**Files:**
- Modify: `timeboprint/src/ui/SettingsDialog.tsx`
- Test: `timeboprint/src/ui/SettingsDialog.test.tsx`

- [ ] **Step 1: Write the failing test**

Append to `timeboprint/src/ui/SettingsDialog.test.tsx` (reuse existing imports; add `DEFAULT_SETTINGS` import if missing):

```typescript
import { DEFAULT_SETTINGS } from '../constants';

describe('SettingsDialog restore colours', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('restores the default task palette', () => {
    usePlanner.getState().updateSettings({ taskPalette: ['#000000'] });
    render(<SettingsDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /restore default colou?rs/i }));
    expect(usePlanner.getState().settings.taskPalette).toEqual(DEFAULT_SETTINGS.taskPalette);
  });
});
```

- [ ] **Step 2: Run it, watch it fail**

Run: `npm test -- --run src/ui/SettingsDialog.test.tsx`
Expected: FAIL — no "Restore default colours" button.

- [ ] **Step 3: Rewrite the dialog with classes + the restore button**

Replace the `return (...)` block in `timeboprint/src/ui/SettingsDialog.tsx` with (all existing labels/handlers preserved; adds grouping + restore action). Add `import { DEFAULT_SETTINGS } from '../constants';` at the top:

```tsx
  return (
    <div className="dialog no-print" role="dialog">
      <div className="dialog__card">
        <h3>Settings</h3>

        <div className="dialog__heading">Planner</div>
        <div className="field field--row">
          <label>Start hour</label>
          <input className="input" aria-label="Start hour" type="number" min={0} max={23}
            value={doc.startHour} onChange={(e) => setRange(Number(e.target.value), doc.endHour)} />
          <label>End hour</label>
          <input className="input" aria-label="End hour" type="number" min={0} max={23}
            value={doc.endHour} onChange={(e) => setRange(doc.startHour, Number(e.target.value))} />
        </div>
        <div className="field"><label>Title</label>
          <input className="input" value={doc.title} onChange={(e) => setText({ title: e.target.value })} /></div>
        <div className="field"><label>Quote</label>
          <textarea className="input" value={doc.quote} onChange={(e) => setText({ quote: e.target.value })} /></div>

        <div className="dialog__heading">Todoist</div>
        <div className="field"><label>Todoist API token</label>
          <input className="input" aria-label="Todoist API token" type="password"
            value={settings.todoistToken ?? ''} onChange={(e) => updateSettings({ todoistToken: e.target.value })} />
          <div className="dialog__hint">Todoist → Settings → Integrations → Developer → API token.</div>
        </div>
        <div className="field"><label>Excluded Todoist projects</label>
          <input className="input" aria-label="Excluded Todoist projects"
            value={(settings.excludedTodoistProjects ?? []).join(', ')}
            onChange={(e) => updateSettings({ excludedTodoistProjects: e.target.value.split(',').map((s) => s.trim()) })} />
          <div className="dialog__hint">Comma-separated project names to skip when importing (case-insensitive).</div>
        </div>

        <div className="dialog__heading">Colours</div>
        <button className="btn" onClick={() => updateSettings({
          skeleton: DEFAULT_SETTINGS.skeleton,
          categories: DEFAULT_SETTINGS.categories,
          taskPalette: DEFAULT_SETTINGS.taskPalette,
        })}>Restore default colours</button>
        <div className="dialog__hint">Re-open the day to re-apply skeleton colours.</div>

        <div className="dialog__heading">Backup</div>
        <div className="field field--row">
          <button className="btn" onClick={download}>Export backup</button>
          <input aria-label="Import backup" type="file" accept="application/json"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </div>

        <div style={{ marginTop: 16 }}>
          <button className="btn btn--primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
```

- [ ] **Step 4: Run tests, watch them pass**

Run: `npm test -- --run src/ui/SettingsDialog.test.tsx`
Expected: PASS (existing token/excluded tests + the new restore test).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/ui/SettingsDialog.tsx timeboprint/src/ui/SettingsDialog.test.tsx
git commit -m "feat(ui): swiss settings modal + restore default colours"
```

---

### Task 6: Printed page — header, grid, legend (planner.css + Planner.tsx)

**Files:**
- Modify: `timeboprint/src/ui/planner.css`
- Modify: `timeboprint/src/ui/Planner.tsx`
- Test: `timeboprint/src/ui/Planner.test.tsx`, `timeboprint/src/ui/Planner.barcode.test.tsx` (must stay green)

- [ ] **Step 1: Replace the page/grid/legend rules in `planner.css`**

In `timeboprint/src/ui/planner.css`, replace everything from the `:root { --row-h ... }` line down to (but NOT including) the `.tray` block you edited in Task 4 with:

```css
:root { --row-h: 34px; --label-w: 34px; }
.page { width: 210mm; min-height: 297mm; background: var(--paper); color: var(--ink);
  font-family: var(--font-sans); padding: 14mm 12mm; box-sizing: border-box; margin: 12px auto; }
.page__title { text-align: center; font-size: var(--fs-display); font-weight: 700;
  text-transform: uppercase; letter-spacing: var(--tracking-caps); }
.page__rule { height: 0; border: none; border-top: 1px solid var(--ink); margin: 8px 0 0; }
.page__date { display: flex; justify-content: flex-end; align-items: baseline; gap: 8px;
  margin-top: 8px; font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .08em; color: var(--ink-2); }
.page__date .blank { display: inline-block; min-width: 90px; border-bottom: 1px solid var(--line); }
.page__quote { text-align: center; font-style: italic; font-size: var(--fs-micro); color: var(--ink-2); margin: 10px 0 14px; }
.colhead { display: flex; padding-left: var(--label-w); font-size: var(--fs-micro);
  text-transform: uppercase; letter-spacing: .06em; color: var(--ink-3); }
.colhead > div { flex: 1; }
.colhead .mid { color: var(--line); }
.grid { position: relative; border: 1px solid var(--line-frame); }
.grid__row { display: flex; height: var(--row-h); border-bottom: 1px solid var(--line); }
.grid__row:last-child { border-bottom: none; }
.grid__hour { width: var(--label-w); display: flex; align-items: center; justify-content: center;
  font-weight: 500; color: var(--ink-2); border-right: 1px solid var(--line); }
.grid__cells { position: relative; flex: 1; }
.grid__cells .col { position: absolute; top: 0; bottom: 0; border-right: 1px solid var(--line-quarter); }
.grid__cells .col.mid { border-right: 1px dotted #f4f4f4; }
.blocks { position: absolute; top: 0; left: var(--label-w); right: 0; bottom: 0; pointer-events: none; }
.blocks > * { pointer-events: auto; }
.barcode { display: block; }
.legend { margin-top: 10px; font-size: var(--fs-micro); }
.legend__title { font-weight: 700; text-transform: uppercase; letter-spacing: var(--tracking-caps);
  color: var(--ink-3); margin-bottom: 6px; }
.legend__row { display: flex; align-items: center; gap: 8px; margin: 3px 0; }
.legend__n { font-weight: 700; color: var(--ink-2); width: 28px; }
.legend__label { flex: 1; }
```

(The screen-only sheet shadow lives in `print.css`'s `@media screen`, updated in Task 9.)

- [ ] **Step 2: Update the header/date markup in `Planner.tsx`**

In `timeboprint/src/ui/Planner.tsx`, replace these three lines:

```tsx
        <div className="page__title"><span>{doc.title}</span></div>
        <div className="page__date">………………  ………  {doc.date.slice(0, 4)}</div>
        <div className="page__quote">{doc.quote}</div>
```

with:

```tsx
        <div className="page__title">{doc.title}</div>
        <hr className="page__rule" />
        <div className="page__date"><span>Date</span><span className="blank" /><span>{doc.date.slice(0, 4)}</span></div>
        <div className="page__quote">{doc.quote}</div>
```

- [ ] **Step 3: Verify**

Run: `npm test -- --run src/ui/Planner.test.tsx src/ui/Planner.barcode.test.tsx`
Expected: PASS (title text still rendered; hours, blocks, tray, barcodes unchanged).

- [ ] **Step 4: Commit**

```bash
git add timeboprint/src/ui/planner.css timeboprint/src/ui/Planner.tsx
git commit -m "style(ui): swiss printed page header, grid, legend"
```

---

### Task 7: Block view — label + ref tag styling

**Files:**
- Modify: `timeboprint/src/ui/BlockView.tsx`
- Test: `timeboprint/src/ui/BlockView.test.tsx` (must stay green)

- [ ] **Step 1: Update the block's inline styles**

In `timeboprint/src/ui/BlockView.tsx`, in the root `<div>`'s `style={{...}}` object, change the typography: replace `fontStyle: 'italic', fontSize: 12,` with `fontSize: 12, fontWeight: 500,` and add `color: '#111',` (drop italic). The full style object becomes:

```tsx
      style={{
        position: 'absolute', top, height, left: `${left}%`, width: `${width}%`,
        background: color, fontSize: 12, fontWeight: 500, color: '#111', overflow: 'hidden',
        boxSizing: 'border-box', padding: '1px 4px', cursor: 'move',
        outline: selected ? '2px solid #111' : 'none',
      }}
```

And the `#refNumber` span style: keep `fontSize: 10, fontWeight: 700` and add `color: '#111'`:

```tsx
          style={{ position: 'absolute', top: 0, right: 2, fontSize: 10, fontWeight: 700, color: '#111' }}
```

- [ ] **Step 2: Verify**

Run: `npm test -- --run src/ui/BlockView.test.tsx`
Expected: PASS (label text + ref `#n` behavior unchanged).

- [ ] **Step 3: Commit**

```bash
git add timeboprint/src/ui/BlockView.tsx
git commit -m "style(ui): swiss block label + ref tag"
```

---

### Task 8: Retune the functional palette

**Files:**
- Modify: `timeboprint/src/constants.ts`
- Test: `timeboprint/src/core/colors.test.ts` (must stay green — it passes its own palette, so this is a non-break check)

- [ ] **Step 1: Replace the palette constants**

In `timeboprint/src/constants.ts`, replace the `CATEGORY` and `TASK_PALETTE` definitions with harmonized values (calmer, still clearly distinct; each task colour separable for the recolor algorithm):

```ts
// Muted, harmonious category colors for the skeleton (Swiss-calm).
export const CATEGORY = {
  sleep: '#e9e3d2',
  meal: '#f0d9a8',
  routineRed: '#c6593f',
  routineGreen: '#5b7d63',
  routineBlue: '#43618f',
  recharge: '#e6c2ad',
  relax: '#cdd8cf',
  anki: '#ecdccd',
} as const;

// Distinct, print-safe palette for Todoist/manual task blocks.
export const TASK_PALETTE = [
  '#e2574c', '#e8a13a', '#6ea84f', '#3f7cac', '#7a5ea6',
  '#d97742', '#3f9a8c', '#b0405a', '#5a8fb0', '#c96e9e',
];
```

- [ ] **Step 2: Verify**

Run: `npm test -- --run src/core/colors.test.ts`
Expected: PASS (the algorithm tests supply their own palette; default-value change does not affect them).
Run: `npm test -- --run`
Expected: 86 passed (85 prior + Task 5's new test).

- [ ] **Step 3: Commit**

```bash
git add timeboprint/src/constants.ts
git commit -m "style(ui): harmonized functional palette"
```

---

### Task 9: Print stylesheet — screen sheet shadow + confirm print frame

**Files:**
- Modify: `timeboprint/src/ui/print.css`

- [ ] **Step 1: Update `print.css`**

Overwrite `timeboprint/src/ui/print.css` with (uses tokens for the screen background/shadow; keeps print rules intact):

```css
@media print {
  @page { size: A4 portrait; margin: 0; }
  body { margin: 0; background: #fff; }
  .no-print, .toolbar { display: none !important; }
  .page { width: 210mm; height: 297mm; margin: 0; box-shadow: none; }
  /* Force background colors to print */
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  /* Hide selection outlines and resize handles in print */
  .blocks > * { outline: none !important; }
}
@media screen {
  body { background: var(--desk); }
  .page { box-shadow: var(--shadow-sheet); margin: 12px auto; }
}
```

- [ ] **Step 2: Verify build + full suite**

Run: `npm run build`
Expected: clean.
Run: `npm test -- --run`
Expected: 86 passed.

- [ ] **Step 3: Commit**

```bash
git add timeboprint/src/ui/print.css
git commit -m "style(ui): screen sheet shadow via tokens; print unchanged"
```

---

### Task 10: Visual verification (real browser, before/after)

**Files:** none (verification only).

- [ ] **Step 1: Ensure the dev server is running**

Run (if not already up): `npm run dev` (background) → http://localhost:5173/.

- [ ] **Step 2: Drive the app + capture screenshots**

Use the playwright-core + system-Chrome harness from the memory note `browser-e2e-recipe` (temp dir, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i playwright-core`, `chromium.launch({ channel: 'chrome' })`, stub Todoist via `addInitScript`). Capture:
  - `screen.png` — toolbar + planner + tray after a stubbed import.
  - `print.png` — after `page.emulateMedia({ media: 'print' })`.
Re-run the 14 functional E2E checks from that recipe.

- [ ] **Step 3: Confirm acceptance**

Verify by looking at the screenshots:
- Sans typography throughout; uppercase tracked title with a hairline rule; no monospace box; clean date row.
- Hairline grid (1px frame), flat color blocks, clean legend with intact barcodes.
- Toolbar/tray look like a designed app (unified buttons, pill chips); Settings is a proper modal.
- Print view: toolbar + tray hidden, sheet fits A4, barcodes present and crisp.
- All 14 E2E checks pass; `npm test -- --run` shows 86 passed; `npm run build` clean.

- [ ] **Step 4: Clean up the temp harness** (leave the repo clean).

---

## Self-Review notes

- **Spec coverage:** tokens (Task 1), shared classes (Task 2), toolbar (3), tray (4), settings modal + restore-colours (5), printed header/grid/legend (6), block styling (7), palette retune (8), screen shadow/print (9), visual verification (10). Global font swap (replaces Georgia) = Task 1 (index.css base + body font). The Vite-starter `index.css` cleanup is folded into Task 1.
- **Contract safety:** no renames of `.page/.grid/.blocks/.tray/.tray__chip/.tray__discard/.legend/.toolbar/.no-print`; all queried labels/texts/roles preserved; `core/barcode.ts` and `<Barcode>` untouched; `print.css` still hides `.no-print` and keeps A4.
- **Test count:** baseline 85 → 86 after Task 5's new restore-colours test. Each task re-runs the relevant suite; Tasks 8–9 re-run the full suite.
- **Placeholder scan:** none — every CSS/JSX change shows the full code.
