# Todoist Block Barcodes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render a scannable Code 128 barcode of a Todoist task's `sourceId` on its planner block — inline when the block is big enough, otherwise via a printed legend keyed by a `#n` reference tag.

**Architecture:** A pure, unit-tested sizing core (`core/barcode.ts`) decides which Todoist blocks can hold a laser-readable barcode inline and assigns `#n` numbers to the rest. `Planner` runs this partition and distributes results to `BlockView` (inline barcode or `#n` tag) and a new `Legend` (overflow barcodes below the grid). Rendering uses JsBarcode → inline SVG. No store/model/persistence changes.

**Tech Stack:** React 18, TypeScript, Vite, Zustand (existing), JsBarcode (new), Vitest + @testing-library/react + jsdom.

> All commands run from `timeboprint/` unless noted. All `git` commands run from the repo root `TimeboPrint/`. Spec: `docs/superpowers/specs/2026-06-06-todoist-barcode-design.md`.

---

## File structure

```
timeboprint/src/
  core/
    barcode.ts          # NEW: pure sizing math + partition (no UI)
    barcode.test.ts     # NEW
  ui/
    Barcode.tsx         # NEW: JsBarcode -> <svg>
    Barcode.test.tsx    # NEW
    Legend.tsx          # NEW: overflow barcode list under the grid
    Planner.tsx         # MODIFY: run partition, pass props, render <Legend>
    Planner.barcode.test.tsx  # NEW: integration (inline + legend + none)
    BlockView.tsx       # MODIFY: render inline <Barcode> or #n tag
    planner.css         # MODIFY: legend + barcode styles
```

No `print.css` change is needed: the legend uses ordinary (non-`.no-print`) elements so it prints by default, and the existing global `print-color-adjust: exact` forces the bars to print.

---

## Task 1: Add JsBarcode dependency

**Files:**
- Modify: `timeboprint/package.json` (via npm)

- [ ] **Step 1: Install JsBarcode and its types**

Run (from `timeboprint/`):
```bash
npm install jsbarcode
npm install -D @types/jsbarcode
```

- [ ] **Step 2: Verify install**

Run:
```bash
node -e "require('jsbarcode'); console.log('ok')"
```
Expected: prints `ok`.

- [ ] **Step 3: Commit**

```bash
git add timeboprint/package.json timeboprint/package-lock.json
git commit -m "chore: add jsbarcode dependency for Code 128 barcodes"
```

---

## Task 2: core/barcode.ts — pure sizing math + partition

A "block" here only needs `source`, `sourceId`, `colSpan`, `startMin`, `endMin`, `colStart`, `id` — all already on `Block`. This module has **no UI imports**.

**Files:**
- Create: `timeboprint/src/core/barcode.ts`
- Create: `timeboprint/src/core/barcode.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `timeboprint/src/core/barcode.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import {
  code128ModuleCount, requiredWidthMm, fitsInline, partition,
} from './barcode';
import { createBlock, type Block } from './model';

const ID16 = '6X7rfFVPjhvv84XG'; // 16 chars, like a Todoist task id

function task(part: Partial<Block>): Block {
  return createBlock({
    label: 't', startMin: 9 * 60, endMin: 10 * 60, colStart: 0, colSpan: 2,
    color: '#000', source: 'todoist', sourceId: ID16, ...part,
  });
}

describe('code128ModuleCount', () => {
  it('uses the set-B upper bound 11n + 35 (excludes quiet zones)', () => {
    expect(code128ModuleCount('A')).toBe(11 * 1 + 35);
    expect(code128ModuleCount(ID16)).toBe(11 * 16 + 35); // 211
  });
});

describe('requiredWidthMm', () => {
  it('a 16-char id needs roughly 55-58mm at X=0.25mm', () => {
    const w = requiredWidthMm(ID16);
    expect(w).toBeGreaterThanOrEqual(55);
    expect(w).toBeLessThanOrEqual(58);
  });
  it('grows with id length', () => {
    expect(requiredWidthMm('AAAAAAAAAAAAAAAAAAAA')).toBeGreaterThan(requiredWidthMm('AAA'));
  });
});

describe('fitsInline', () => {
  it('true for a wide (2-col) and long (60min) block', () => {
    expect(fitsInline(ID16, { colSpan: 2, durationMin: 60 })).toBe(true);
  });
  it('false for a 1-column block (too narrow)', () => {
    expect(fitsInline(ID16, { colSpan: 1, durationMin: 60 })).toBe(false);
  });
  it('false for a very short block (too little height)', () => {
    expect(fitsInline(ID16, { colSpan: 2, durationMin: 30 })).toBe(false);
  });
});

describe('partition', () => {
  it('splits todoist+sourceId blocks into inline vs numbered legend', () => {
    const big = task({ colSpan: 2, startMin: 9 * 60, endMin: 10 * 60 });          // fits
    const small = task({ colSpan: 1, startMin: 11 * 60, endMin: 11 * 60 + 30 });  // legend
    const manual = task({ source: 'manual', colSpan: 1, startMin: 8 * 60, endMin: 8 * 60 + 30 });
    const noId = task({ sourceId: undefined, colSpan: 1, startMin: 7 * 60, endMin: 7 * 60 + 30 });
    const { inline, legend } = partition([small, big, manual, noId]);
    expect(inline.has(big.id)).toBe(true);
    expect(inline.has(small.id)).toBe(false);
    expect(legend).toEqual([{ id: small.id, n: 1 }]);
  });

  it('numbers legend entries by start time', () => {
    const later = task({ colSpan: 1, startMin: 14 * 60, endMin: 14 * 60 + 30 });
    const earlier = task({ colSpan: 1, startMin: 8 * 60, endMin: 8 * 60 + 30 });
    const { legend } = partition([later, earlier]);
    expect(legend).toEqual([{ id: earlier.id, n: 1 }, { id: later.id, n: 2 }]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/core/barcode.test.ts`
Expected: FAIL — module './barcode' has no such exports.

- [ ] **Step 3: Implement**

Create `timeboprint/src/core/barcode.ts`:
```ts
import type { Block } from './model';

// --- Geometry constants (tunable in one place) ---
export const X_DIM_MM = 0.25;        // narrowest bar width (laser-reliable)
export const QUIET_MODULES = 10;     // quiet zone each side, in modules
export const MIN_INLINE_BAR_MM = 5;  // minimum inline barcode bar height
export const LABEL_LINE_MM = 3;      // space reserved for the label above an inline barcode
export const LEGEND_BAR_MM = 9;      // barcode height in the legend
export const MM_PER_COLUMN = 45.25;  // (190mm content - ~9mm label col) / 4
export const MM_PER_MIN = 0.15;      // 34px row ~= 9mm/hour / 60
const BLOCK_PADDING_MM = 2;          // horizontal padding inside a block (both sides)

/** Conservative Code 128 set-B module count: start(11) + 11/char + checksum(11) + stop(13). */
export function code128ModuleCount(value: string): number {
  return 11 * value.length + 35;
}

/** Total printed width including quiet zones, in millimetres. */
export function requiredWidthMm(value: string): number {
  return (code128ModuleCount(value) + 2 * QUIET_MODULES) * X_DIM_MM;
}

export function innerWidthMm(colSpan: number): number {
  return colSpan * MM_PER_COLUMN - BLOCK_PADDING_MM;
}

export function innerHeightMm(durationMin: number): number {
  return durationMin * MM_PER_MIN;
}

/** A block can hold the barcode inline when it is wide enough AND tall enough. */
export function fitsInline(value: string, block: { colSpan: number; durationMin: number }): boolean {
  return (
    innerWidthMm(block.colSpan) >= requiredWidthMm(value) &&
    innerHeightMm(block.durationMin) >= LABEL_LINE_MM + MIN_INLINE_BAR_MM
  );
}

export interface LegendEntry { id: string; n: number; }
export interface Partition { inline: Set<string>; legend: LegendEntry[]; }

/**
 * Decide, for each Todoist block with a sourceId, whether its barcode renders inline.
 * The rest get sequential #n numbers ordered by start time. Other blocks are ignored.
 */
export function partition(blocks: Block[]): Partition {
  const tasks = blocks
    .filter((b) => b.source === 'todoist' && !!b.sourceId)
    .sort((a, z) => a.startMin - z.startMin || a.colStart - z.colStart);

  const inline = new Set<string>();
  const legend: LegendEntry[] = [];
  let n = 1;
  for (const b of tasks) {
    if (fitsInline(b.sourceId!, { colSpan: b.colSpan, durationMin: b.endMin - b.startMin })) {
      inline.add(b.id);
    } else {
      legend.push({ id: b.id, n: n++ });
    }
  }
  return { inline, legend };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/core/barcode.test.ts`
Expected: PASS (all cases).

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/core/barcode.ts timeboprint/src/core/barcode.test.ts
git commit -m "feat(core): barcode sizing math and todoist block partition"
```

---

## Task 3: ui/Barcode.tsx — JsBarcode SVG component

**Files:**
- Create: `timeboprint/src/ui/Barcode.tsx`
- Create: `timeboprint/src/ui/Barcode.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `timeboprint/src/ui/Barcode.test.tsx`:
```tsx
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { Barcode } from './Barcode';

describe('Barcode', () => {
  it('renders an svg with the barcode class', () => {
    const { container } = render(<Barcode value="6X7rfFVPjhvv84XG" heightMm={9} />);
    expect(container.querySelector('svg.barcode')).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/ui/Barcode.test.tsx`
Expected: FAIL — './Barcode' missing.

- [ ] **Step 3: Implement**

Create `timeboprint/src/ui/Barcode.tsx`:
```tsx
import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { X_DIM_MM, QUIET_MODULES } from '../core/barcode';

const PX_PER_MM = 96 / 25.4; // CSS px per mm (1 CSS px = 1/96 inch)

interface Props { value: string; heightMm: number; }

export function Barcode({ value, heightMm }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    JsBarcode(el, value, {
      format: 'CODE128',
      displayValue: false,
      width: X_DIM_MM * PX_PER_MM,
      height: heightMm * PX_PER_MM,
      margin: QUIET_MODULES * X_DIM_MM * PX_PER_MM,
      background: '#ffffff',
      lineColor: '#000000',
    });
  }, [value, heightMm]);
  return <svg ref={ref} className="barcode" />;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/ui/Barcode.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add timeboprint/src/ui/Barcode.tsx timeboprint/src/ui/Barcode.test.tsx
git commit -m "feat(ui): Code 128 barcode SVG component (JsBarcode)"
```

---

## Task 4: Wire barcodes into Planner, BlockView, and a new Legend

These three change together (BlockView needs props from Planner; Legend needs Planner), so this task uses one integration test that exercises all paths.

**Files:**
- Create: `timeboprint/src/ui/Legend.tsx`
- Create: `timeboprint/src/ui/Planner.barcode.test.tsx`
- Modify: `timeboprint/src/ui/BlockView.tsx`
- Modify: `timeboprint/src/ui/Planner.tsx`

- [ ] **Step 1: Write the failing integration test**

Create `timeboprint/src/ui/Planner.barcode.test.tsx`:
```tsx
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';
import { createBlock } from '../core/model';

const ID16 = '6X7rfFVPjhvv84XG';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
  // Add a fitting todoist block (2 cols, 60 min) and a too-small one (1 col, 30 min).
  const big = createBlock({ label: 'Write report', startMin: 9 * 60, endMin: 10 * 60, colStart: 0, colSpan: 2, color: '#abc', source: 'todoist', sourceId: ID16 });
  const small = createBlock({ label: 'Call Bob', startMin: 11 * 60, endMin: 11 * 60 + 30, colStart: 0, colSpan: 1, color: '#cba', source: 'todoist', sourceId: 'AB12cd34EF56gh78' });
  const doc = usePlanner.getState().doc!;
  usePlanner.setState({ doc: { ...doc, blocks: [...doc.blocks, big, small] } });
});

describe('Planner barcodes', () => {
  it('renders an inline barcode for a block that fits', () => {
    render(<Planner />);
    expect(document.querySelectorAll('.block__barcode svg.barcode').length).toBe(1);
  });

  it('puts a too-small task in the legend with a #n tag', () => {
    render(<Planner />);
    expect(screen.getByText('Call Bob')).toBeInTheDocument();
    expect(screen.getAllByText('#1').length).toBeGreaterThanOrEqual(1); // on block and in legend
    expect(document.querySelectorAll('.legend svg.barcode').length).toBe(1);
  });

  it('renders no barcodes for non-todoist (skeleton) blocks', () => {
    render(<Planner />);
    // exactly two barcodes total: one inline + one legend
    expect(document.querySelectorAll('svg.barcode').length).toBe(2);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/ui/Planner.barcode.test.tsx`
Expected: FAIL — `.block__barcode` / `.legend` / `Legend` not present yet.

- [ ] **Step 3: Create the Legend component**

Create `timeboprint/src/ui/Legend.tsx`:
```tsx
import { Barcode } from './Barcode';
import { LEGEND_BAR_MM } from '../core/barcode';

export interface LegendRow { n: number; label: string; value: string; }

export function Legend({ entries }: { entries: LegendRow[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="legend">
      <div className="legend__title">Todoist tasks</div>
      {entries.map((e) => (
        <div className="legend__row" key={e.n}>
          <span className="legend__n">#{e.n}</span>
          <span className="legend__label">{e.label}</span>
          <Barcode value={e.value} heightMm={LEGEND_BAR_MM} />
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Modify BlockView to render an inline barcode or a #n tag**

In `timeboprint/src/ui/BlockView.tsx`:

Replace the imports at the top:
```tsx
import { useRef } from 'react';
import type { Block } from '../core/model';
import { usePlanner } from '../store/usePlanner';
```
with:
```tsx
import { useRef } from 'react';
import type { Block } from '../core/model';
import { usePlanner } from '../store/usePlanner';
import { Barcode } from './Barcode';
import { MIN_INLINE_BAR_MM } from '../core/barcode';
```

Replace the Props interface:
```tsx
interface Props { block: Block; startHour: number; rowH: number; totalMin: number; }
```
with:
```tsx
interface Props {
  block: Block;
  startHour: number;
  rowH: number;
  totalMin: number;
  barcodeInline?: boolean;
  refNumber?: number;
}
```

Replace the function signature:
```tsx
export function BlockView({ block, startHour, rowH }: Props) {
```
with:
```tsx
export function BlockView({ block, startHour, rowH, barcodeInline, refNumber }: Props) {
```

Then, inside the returned `<div>`, replace this:
```tsx
      {block.label}
      {selected && (
```
with:
```tsx
      {block.label}
      {block.source === 'todoist' && block.sourceId && barcodeInline && (
        <div
          className="block__barcode"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: '#fff', lineHeight: 0 }}
        >
          <Barcode value={block.sourceId} heightMm={MIN_INLINE_BAR_MM} />
        </div>
      )}
      {block.source === 'todoist' && block.sourceId && !barcodeInline && refNumber != null && (
        <span
          className="block__ref"
          style={{ position: 'absolute', top: 0, right: 2, fontSize: 10, fontWeight: 700 }}
        >
          #{refNumber}
        </span>
      )}
      {selected && (
```

- [ ] **Step 5: Modify Planner to run partition, pass props, and render the legend**

In `timeboprint/src/ui/Planner.tsx`:

Replace the imports:
```tsx
import { usePlanner } from '../store/usePlanner';
import { BlockView } from './BlockView';
import './planner.css';
```
with:
```tsx
import { usePlanner } from '../store/usePlanner';
import { BlockView } from './BlockView';
import { Legend } from './Legend';
import { partition } from '../core/barcode';
import './planner.css';
```

Immediately after `const gridHeight = hours.length * ROW_H;`, add:
```tsx
  const { inline, legend } = partition(doc.blocks);
  const refMap = new Map(legend.map((e) => [e.id, e.n]));
  const legendRows = legend.map((e) => {
    const b = doc.blocks.find((x) => x.id === e.id)!;
    return { n: e.n, label: b.label, value: b.sourceId! };
  });
```

Replace the block-mapping line:
```tsx
          {doc.blocks.map((b) => (
            <BlockView key={b.id} block={b} startHour={doc.startHour} rowH={ROW_H} totalMin={totalMin} />
          ))}
```
with:
```tsx
          {doc.blocks.map((b) => (
            <BlockView
              key={b.id}
              block={b}
              startHour={doc.startHour}
              rowH={ROW_H}
              totalMin={totalMin}
              barcodeInline={inline.has(b.id)}
              refNumber={refMap.get(b.id)}
            />
          ))}
```

Finally, replace the closing of the grid + page:
```tsx
        </div>
      </div>
    </div>
  );
}
```
with:
```tsx
        </div>
      </div>

      <Legend entries={legendRows} />
    </div>
  );
}
```
(The first `</div>` closes `.blocks`, the second closes `.grid`; `<Legend>` then sits inside `.page` after the grid, before the final `</div>` that closes `.page`.)

- [ ] **Step 6: Run to verify it passes**

Run: `npx vitest run src/ui/Planner.barcode.test.tsx`
Expected: PASS (all three cases).

- [ ] **Step 7: Run the full UI suite to check nothing regressed**

Run: `npx vitest run src/ui`
Expected: PASS (existing Planner/BlockView/Toolbar/SettingsDialog tests + new ones).

- [ ] **Step 8: Commit**

```bash
git add timeboprint/src/ui/Legend.tsx timeboprint/src/ui/Planner.barcode.test.tsx timeboprint/src/ui/BlockView.tsx timeboprint/src/ui/Planner.tsx
git commit -m "feat(ui): inline barcodes on todoist blocks + legend fallback"
```

---

## Task 5: Legend and barcode styles

**Files:**
- Modify: `timeboprint/src/ui/planner.css`

- [ ] **Step 1: Append styles**

Append to `timeboprint/src/ui/planner.css`:
```css
.barcode { display: block; }
.block__barcode { padding: 0 1px; }
.legend { margin-top: 8px; font-size: 11px; }
.legend__title { font-weight: 700; margin-bottom: 4px; }
.legend__row { display: flex; align-items: center; gap: 8px; margin: 2px 0; }
.legend__n { font-weight: 700; width: 28px; }
.legend__label { flex: 1; }
```

- [ ] **Step 2: Verify tests still pass**

Run: `npx vitest run src/ui/Planner.barcode.test.tsx`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add timeboprint/src/ui/planner.css
git commit -m "style(ui): legend and inline barcode layout"
```

---

## Final verification

- [ ] Full suite: `npx vitest run` (from `timeboprint/`) — all green (existing 34 + new barcode/Barcode/Planner-barcode tests).
- [ ] Type check: `npx tsc --noEmit` — no errors.
- [ ] Build: `npm run build` — succeeds.
- [ ] Commit anything outstanding.

**Manual check (optional, requires a printer + laser scanner):** because Todoist import does not exist yet, temporarily add a todoist block in a test or via devtools (`usePlanner.setState`) with a real task id, print to PDF, and confirm the inline/legend barcode scans. This is not part of the automated suite.

---

## Self-review notes (author)

- **Spec coverage:** Code 128 of raw `sourceId` (Tasks 3/4); todoist-only with sourceId guard (Task 4 BlockView conditions, Task 2 `partition` filter); laser sizing via `X_DIM_MM`/quiet zones (Task 2/3); hybrid inline-vs-legend with `#n` (Tasks 2/4); legend prints, no `print.css` change (Task 4/5, noted); pure tested core + component structure tests with JsBarcode-under-jsdom handled by asserting the `svg.barcode` element exists rather than pixels (Tasks 2/3/4); no store/model/persistence changes (whole plan). Out-of-scope items (import, QR, write-back, settings, in-app authoring) are not built.
- **Type consistency:** `partition` returns `{ inline: Set<string>; legend: { id; n }[] }` in Task 2 and is consumed identically in Task 4; `Barcode` props `{ value, heightMm }` defined in Task 3 and used in Task 4 (`Legend`) and BlockView; `LegendRow { n, label, value }` defined in Task 4 `Legend.tsx` and built by `Planner`; constants `MIN_INLINE_BAR_MM`, `LEGEND_BAR_MM`, `X_DIM_MM`, `QUIET_MODULES` exported from `core/barcode.ts` (Task 2) and imported where used.
- **No placeholders:** every step shows exact code and exact before/after edit anchors against the current files.
```
