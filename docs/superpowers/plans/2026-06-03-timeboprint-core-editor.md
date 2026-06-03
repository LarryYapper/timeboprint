# TimeboPrint Core Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local, no-backend React web app that recreates the "Timeboxing 6.0" daily planner as a printable A4 page, with a custom grid where colored time blocks can be created, moved, resized, recolored, and saved per date.

**Architecture:** Pure logic cores (`time`, `model`, `colors`) with zero UI dependencies, wrapped by a Zustand store that autosaves to localStorage, rendered by a custom CSS-grid planner whose DOM is the print target (WYSIWYG). Integrations (Todoist, Google Calendar) are deliberately out of this plan and arrive later behind interfaces.

**Tech Stack:** React 18, TypeScript, Vite, Zustand, @dnd-kit/core, nanoid, Vitest + @testing-library/react + jsdom.

---

## Scope of this plan

In scope: project scaffold; `core/time`; `core/model`; `core/colors`; `persistence`; `store`; the planner grid; create/move/resize/recolor/delete/label-edit of blocks; the editable skeleton; settings (range, quote, title, skeleton editor, color palette); date navigation/archive; export/import backup; print stylesheet.

Out of scope (later plans): Todoist, Google Calendar, the ● ● ● connector dots (visual polish), named per-weekday templates.

At the end of this plan you have a working printable editor using manually-created and skeleton blocks.

---

## File structure

```
timeboprint/
  index.html
  package.json
  tsconfig.json
  vite.config.ts
  vitest.config.ts
  src/
    main.tsx                 # React entry
    App.tsx                  # layout: toolbar + palette + planner
    core/
      time.ts                # pure time + geometry math
      time.test.ts
      model.ts               # types + DayDoc operations
      model.test.ts
      colors.ts              # vibrant graph-coloring
      colors.test.ts
    persistence/
      storage.ts             # localStorage + export/import
      storage.test.ts
    store/
      usePlanner.ts          # Zustand store wiring core -> UI -> persistence
    ui/
      Toolbar.tsx
      Planner.tsx            # the A4 grid (print target)
      BlockView.tsx          # one block (move/resize handles)
      SettingsDialog.tsx
      Palette.tsx            # empty placeholder for now (Todoist plan fills it)
      planner.css
      print.css
    constants.ts             # palette, default skeleton, defaults
```

**Responsibilities:** `core/*` is pure and UI-free (the tested heart). `persistence` only knows localStorage + JSON. `store` is the only place that mutates state and triggers saves. `ui/*` is presentational + pointer handling, calling store actions. `constants.ts` holds the 6.0 colors and default skeleton so they live in one place.

---

## Task 1: Project scaffold

**Files:**
- Create: `timeboprint/package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`

- [ ] **Step 1: Scaffold Vite React-TS project**

Run:
```bash
npm create vite@latest timeboprint -- --template react-ts
cd timeboprint
npm install
npm install zustand @dnd-kit/core nanoid
npm install -D vitest @testing-library/react @testing-library/jest-dom jsdom @testing-library/user-event
```

- [ ] **Step 2: Add test config**

Create `vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/test-setup.ts'] },
});
```

Create `src/test-setup.ts`:
```ts
import '@testing-library/jest-dom';
```

- [ ] **Step 3: Add test script**

In `package.json` `"scripts"`, add: `"test": "vitest run"`, `"test:watch": "vitest"`.

- [ ] **Step 4: Replace App with a placeholder**

Create `src/App.tsx`:
```tsx
export default function App() {
  return <div>TimeboPrint</div>;
}
```

- [ ] **Step 5: Verify it runs and tests run**

Run: `npm run test`
Expected: "No test files found" (exit 0) — config is valid.
Run: `npm run dev` then open the URL.
Expected: page shows "TimeboPrint".

- [ ] **Step 6: Commit**

```bash
git init
git add -A
git commit -m "chore: scaffold Vite React-TS project with Vitest"
```

---

## Task 2: core/time — time & geometry math

A "block" rectangle is `{ startMin, endMin, colStart, colSpan }`. `colEnd = colStart + colSpan`. Columns are integers 0..3 (four 15-min columns). Vertical units are minutes from midnight, multiples of 15.

**Files:**
- Create: `src/core/time.ts`, `src/core/time.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/core/time.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { snapMinutes, clamp, rangesOverlap, rangesAdjacent, rectsTouch } from './time';

describe('snapMinutes', () => {
  it('snaps to nearest 15', () => {
    expect(snapMinutes(367)).toBe(360);   // 6:07 -> 6:00
    expect(snapMinutes(373)).toBe(375);   // 6:13 -> 6:15
    expect(snapMinutes(360)).toBe(360);
  });
});

describe('clamp', () => {
  it('bounds a value', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});

describe('rangesOverlap', () => {
  it('true when intervals share interior', () => {
    expect(rangesOverlap(0, 30, 15, 45)).toBe(true);
  });
  it('false when only touching at an endpoint', () => {
    expect(rangesOverlap(0, 30, 30, 60)).toBe(false);
  });
});

describe('rangesAdjacent', () => {
  it('true when one ends exactly where the other begins', () => {
    expect(rangesAdjacent(0, 30, 30, 60)).toBe(true);
    expect(rangesAdjacent(30, 60, 0, 30)).toBe(true);
  });
  it('false when overlapping or separated', () => {
    expect(rangesAdjacent(0, 30, 15, 45)).toBe(false);
    expect(rangesAdjacent(0, 30, 45, 60)).toBe(false);
  });
});

describe('rectsTouch', () => {
  const a = { startMin: 420, endMin: 480, colStart: 0, colSpan: 3 }; // 7:00-8:00 cols 0..3
  it('overlapping rectangles touch', () => {
    const b = { startMin: 450, endMin: 510, colStart: 2, colSpan: 2 };
    expect(rectsTouch(a, b)).toBe(true);
  });
  it('vertically stacked, horizontally overlapping rectangles touch', () => {
    const b = { startMin: 480, endMin: 540, colStart: 0, colSpan: 2 }; // starts where a ends
    expect(rectsTouch(a, b)).toBe(true);
  });
  it('side-by-side, vertically overlapping rectangles touch', () => {
    const b = { startMin: 420, endMin: 480, colStart: 3, colSpan: 1 }; // col 3 begins where a ends (col 3)
    expect(rectsTouch(a, b)).toBe(true);
  });
  it('diagonally separated rectangles do not touch', () => {
    const b = { startMin: 540, endMin: 600, colStart: 3, colSpan: 1 };
    expect(rectsTouch(a, b)).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/core/time.test.ts`
Expected: FAIL — module './time' has no such exports.

- [ ] **Step 3: Implement**

Create `src/core/time.ts`:
```ts
export const SNAP = 15; // minutes
export const COLS = 4;

export function snapMinutes(min: number, step = SNAP): number {
  return Math.round(min / step) * step;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** True when intervals share interior (touching endpoints is NOT overlap). */
export function rangesOverlap(a1: number, a2: number, b1: number, b2: number): boolean {
  return a1 < b2 && b1 < a2;
}

/** True when intervals meet exactly at an endpoint. */
export function rangesAdjacent(a1: number, a2: number, b1: number, b2: number): boolean {
  return a2 === b1 || b2 === a1;
}

export interface Rect {
  startMin: number;
  endMin: number;
  colStart: number;
  colSpan: number;
}

/** Two rectangles "touch" if their closures intersect: they overlap, or share an edge. */
export function rectsTouch(a: Rect, b: Rect): boolean {
  const aColEnd = a.colStart + a.colSpan;
  const bColEnd = b.colStart + b.colSpan;
  const vOverlap = rangesOverlap(a.startMin, a.endMin, b.startMin, b.endMin);
  const vAdjacent = rangesAdjacent(a.startMin, a.endMin, b.startMin, b.endMin);
  const hOverlap = rangesOverlap(a.colStart, aColEnd, b.colStart, bColEnd);
  const hAdjacent = rangesAdjacent(a.colStart, aColEnd, b.colStart, bColEnd);
  // Touch = overlap in both axes, OR overlap in one axis and adjacency in the other.
  if (vOverlap && hOverlap) return true;
  if (vOverlap && hAdjacent) return true;
  if (hOverlap && vAdjacent) return true;
  return false; // corner-only contact (both adjacent) does not count as touching
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/core/time.test.ts`
Expected: PASS (all cases).

- [ ] **Step 5: Commit**

```bash
git add src/core/time.ts src/core/time.test.ts
git commit -m "feat(core): time and rectangle-geometry helpers"
```

---

## Task 3: core/model — types & DayDoc operations

**Files:**
- Create: `src/core/model.ts`, `src/core/model.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/core/model.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import {
  createBlock, addBlock, updateBlock, deleteBlock, moveBlock, resizeBlock,
  newDay, type DayDoc, type Settings,
} from './model';

const settings: Settings = {
  skeleton: [createBlock({ label: 'Spánek', startMin: 6 * 60, endMin: 7 * 60, colStart: 0, colSpan: 4, color: '#ffe08a', source: 'skeleton' })],
  categories: [], taskPalette: ['#f00', '#0f0'], deselectedCalendars: [],
};

describe('newDay', () => {
  it('clones the skeleton into a fresh dated doc', () => {
    const d = newDay('2026-06-03', settings);
    expect(d.date).toBe('2026-06-03');
    expect(d.startHour).toBe(6);
    expect(d.endHour).toBe(23);
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0].source).toBe('skeleton');
    // cloned, not shared
    expect(d.blocks[0].id).not.toBe(settings.skeleton[0].id);
  });
});

describe('block ops', () => {
  const base = (): DayDoc => newDay('2026-06-03', { ...settings, skeleton: [] });

  it('addBlock appends', () => {
    const b = createBlock({ label: 'Task', startMin: 540, endMin: 570, colStart: 0, colSpan: 2, color: '#f00', source: 'manual' });
    const d = addBlock(base(), b);
    expect(d.blocks).toHaveLength(1);
  });

  it('moveBlock snaps and keeps duration', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = moveBlock(d, b.id, { startMin: 613, colStart: 2 }); // 10:13 -> 10:15
    const m = d.blocks[0];
    expect(m.startMin).toBe(615);
    expect(m.endMin).toBe(675); // duration 60 preserved
    expect(m.colStart).toBe(2);
  });

  it('moveBlock clamps columns so colStart+colSpan<=4', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 570, colStart: 0, colSpan: 3, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = moveBlock(d, b.id, { startMin: 540, colStart: 3 }); // would overflow
    expect(d.blocks[0].colStart).toBe(1); // clamped to fit span 3
  });

  it('resizeBlock enforces 15-min minimum', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = resizeBlock(d, b.id, { endMin: 545 }); // snaps to 540, but min 15 -> 555
    expect(d.blocks[0].endMin).toBe(555);
  });

  it('updateBlock patches label/color', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = updateBlock(d, b.id, { label: 'New', color: '#0f0' });
    expect(d.blocks[0].label).toBe('New');
    expect(d.blocks[0].color).toBe('#0f0');
  });

  it('deleteBlock removes by id', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = deleteBlock(d, b.id);
    expect(d.blocks).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/core/model.test.ts`
Expected: FAIL — './model' exports missing.

- [ ] **Step 3: Implement**

Create `src/core/model.ts`:
```ts
import { nanoid } from 'nanoid';
import { snapMinutes, clamp, COLS } from './time';

export type BlockSource = 'skeleton' | 'todoist' | 'calendar' | 'manual';

export interface Block {
  id: string;
  label: string;
  startMin: number;
  endMin: number;
  colStart: number; // 0..3
  colSpan: number;  // 1..4
  color: string;
  source: BlockSource;
  sourceId?: string;
  locked?: boolean;
}

export interface DayDoc {
  date: string; // YYYY-MM-DD
  startHour: number;
  endHour: number;
  title: string;
  quote: string;
  blocks: Block[];
}

export interface Settings {
  skeleton: Block[];
  categories: { name: string; color: string }[];
  taskPalette: string[];
  deselectedCalendars: string[];
  todoistToken?: string;
  googleClientId?: string;
}

export const DEFAULT_TITLE = 'Timeboxing';
export const DEFAULT_QUOTE =
  '„What I do everyday matters more than what I do once in a while." – Gretchen Rubin';

export function createBlock(p: Omit<Block, 'id'> & { id?: string }): Block {
  return { id: p.id ?? nanoid(), ...p };
}

export function newDay(date: string, settings: Settings, startHour = 6, endHour = 23): DayDoc {
  return {
    date,
    startHour,
    endHour,
    title: DEFAULT_TITLE,
    quote: DEFAULT_QUOTE,
    blocks: settings.skeleton.map((b) => ({ ...b, id: nanoid() })),
  };
}

export function addBlock(doc: DayDoc, block: Block): DayDoc {
  return { ...doc, blocks: [...doc.blocks, block] };
}

export function updateBlock(doc: DayDoc, id: string, patch: Partial<Block>): DayDoc {
  return { ...doc, blocks: doc.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) };
}

export function deleteBlock(doc: DayDoc, id: string): DayDoc {
  return { ...doc, blocks: doc.blocks.filter((b) => b.id !== id) };
}

function fitColStart(colStart: number, colSpan: number): number {
  return clamp(colStart, 0, COLS - colSpan);
}

// internal helper to map a single block
function mapBlock(doc: DayDoc, id: string, fn: (b: Block) => Block): DayDoc {
  return { ...doc, blocks: doc.blocks.map((b) => (b.id === id ? fn(b) : b)) };
}

export function moveBlock(doc: DayDoc, id: string, to: { startMin: number; colStart: number }): DayDoc {
  return mapBlock(doc, id, (b) => {
    const dur = b.endMin - b.startMin;
    const startMin = snapMinutes(to.startMin);
    return { ...b, startMin, endMin: startMin + dur, colStart: fitColStart(to.colStart, b.colSpan) };
  });
}

export function resizeBlock(
  doc: DayDoc,
  id: string,
  edges: { startMin?: number; endMin?: number; colStart?: number; colSpan?: number },
): DayDoc {
  return mapBlock(doc, id, (b) => {
    let startMin = edges.startMin != null ? snapMinutes(edges.startMin) : b.startMin;
    let endMin = edges.endMin != null ? snapMinutes(edges.endMin) : b.endMin;
    if (endMin - startMin < 15) {
      if (edges.endMin != null) endMin = startMin + 15;
      else startMin = endMin - 15;
    }
    const colSpan = edges.colSpan != null ? clamp(edges.colSpan, 1, COLS) : b.colSpan;
    const colStart = fitColStart(edges.colStart != null ? edges.colStart : b.colStart, colSpan);
    return { ...b, startMin, endMin, colStart, colSpan };
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/core/model.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/model.ts src/core/model.test.ts
git commit -m "feat(core): DayDoc model and block operations"
```

---

## Task 4: core/colors — vibrant graph coloring

**Files:**
- Create: `src/core/colors.ts`, `src/core/colors.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/core/colors.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { assignColors } from './colors';
import { createBlock, type Block } from './model';

const palette = ['#e11', '#1e1', '#11e', '#ee1'];

function mk(part: Partial<Block>): Block {
  return createBlock({
    label: 't', startMin: 0, endMin: 30, colStart: 0, colSpan: 1,
    color: '#000', source: 'manual', ...part,
  });
}

describe('assignColors', () => {
  it('gives touching task blocks different colors', () => {
    const a = mk({ startMin: 420, endMin: 480, colStart: 0, colSpan: 2 });
    const b = mk({ startMin: 450, endMin: 510, colStart: 1, colSpan: 2 }); // overlaps a
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  it('does not recolor skeleton blocks but respects them as constraints', () => {
    const sk = mk({ source: 'skeleton', color: '#e11', startMin: 420, endMin: 480, colStart: 0, colSpan: 2 });
    const task = mk({ startMin: 420, endMin: 480, colStart: 2, colSpan: 1 }); // adjacent to skeleton
    const map = assignColors([sk, task], palette);
    expect(map[sk.id]).toBe('#e11');          // unchanged
    expect(map[task.id]).not.toBe('#e11');    // avoids the neighbor's color
  });

  it('non-touching blocks may share a color (palette reuse)', () => {
    const a = mk({ startMin: 360, endMin: 390, colStart: 0, colSpan: 1 });
    const b = mk({ startMin: 1200, endMin: 1230, colStart: 0, colSpan: 1 });
    const map = assignColors([a, b], palette);
    expect(map[a.id]).toBe(palette[0]);
    expect(map[b.id]).toBe(palette[0]);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/core/colors.test.ts`
Expected: FAIL — './colors' missing.

- [ ] **Step 3: Implement**

Create `src/core/colors.ts`:
```ts
import type { Block } from './model';
import { rectsTouch } from './time';

const RECOLOR: ReadonlySet<Block['source']> = new Set(['manual', 'todoist', 'calendar']);

/**
 * Returns a map of block.id -> color.
 * Fixed-source blocks (e.g. 'skeleton') keep their own color and act as constraints.
 * Recolorable blocks get the first palette color not used by any touching neighbor.
 */
export function assignColors(blocks: Block[], palette: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const b of blocks) result[b.id] = b.color; // default: keep existing

  const neighbors = (b: Block) => blocks.filter((o) => o.id !== b.id && rectsTouch(b, o));

  // Deterministic order so output is stable.
  const recolorable = blocks
    .filter((b) => RECOLOR.has(b.source))
    .sort((a, z) => a.startMin - z.startMin || a.colStart - z.colStart);

  const usage: Record<string, number> = Object.fromEntries(palette.map((c) => [c, 0]));

  for (const b of recolorable) {
    const taken = new Set(neighbors(b).map((n) => result[n.id]));
    let chosen = palette.find((c) => !taken.has(c));
    if (!chosen) {
      // palette exhausted among neighbors: pick globally least-used color
      chosen = [...palette].sort((x, y) => usage[x] - usage[y])[0];
    }
    result[b.id] = chosen;
    usage[chosen] = (usage[chosen] ?? 0) + 1;
  }
  return result;
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/core/colors.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/colors.ts src/core/colors.test.ts
git commit -m "feat(core): vibrant graph-coloring for task blocks"
```

---

## Task 5: persistence — localStorage archive + backup

**Files:**
- Create: `src/persistence/storage.ts`, `src/persistence/storage.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/persistence/storage.test.ts`:
```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { saveDay, loadDay, listDays, saveSettings, loadSettings, exportAll, importAll } from './storage';
import { newDay, type Settings } from '../core/model';

const settings: Settings = { skeleton: [], categories: [], taskPalette: ['#f00'], deselectedCalendars: [] };

beforeEach(() => localStorage.clear());

describe('day archive', () => {
  it('saves and loads a day by date', () => {
    const d = newDay('2026-06-03', settings);
    saveDay(d);
    expect(loadDay('2026-06-03')?.date).toBe('2026-06-03');
  });
  it('loadDay returns null for unknown date', () => {
    expect(loadDay('1999-01-01')).toBeNull();
  });
  it('listDays returns sorted dates', () => {
    saveDay(newDay('2026-06-05', settings));
    saveDay(newDay('2026-06-03', settings));
    expect(listDays()).toEqual(['2026-06-03', '2026-06-05']);
  });
});

describe('settings', () => {
  it('round-trips settings', () => {
    saveSettings(settings);
    expect(loadSettings()?.taskPalette).toEqual(['#f00']);
  });
});

describe('backup', () => {
  it('export then import restores everything', () => {
    saveDay(newDay('2026-06-03', settings));
    saveSettings(settings);
    const blob = exportAll();
    localStorage.clear();
    importAll(blob);
    expect(loadDay('2026-06-03')).not.toBeNull();
    expect(loadSettings()).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/persistence/storage.test.ts`
Expected: FAIL — './storage' missing.

- [ ] **Step 3: Implement**

Create `src/persistence/storage.ts`:
```ts
import type { DayDoc, Settings } from '../core/model';

const DAY_PREFIX = 'day:';
const SETTINGS_KEY = 'settings';

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    // QuotaExceededError or private-mode failure: surface but never throw into the UI flow.
    console.error('Storage write failed', key, e);
  }
}

export function saveDay(doc: DayDoc): void {
  safeSet(DAY_PREFIX + doc.date, JSON.stringify(doc));
}

export function loadDay(date: string): DayDoc | null {
  const raw = localStorage.getItem(DAY_PREFIX + date);
  return raw ? (JSON.parse(raw) as DayDoc) : null;
}

export function listDays(): string[] {
  const dates: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(DAY_PREFIX)) dates.push(k.slice(DAY_PREFIX.length));
  }
  return dates.sort();
}

export function saveSettings(s: Settings): void {
  safeSet(SETTINGS_KEY, JSON.stringify(s));
}

export function loadSettings(): Settings | null {
  const raw = localStorage.getItem(SETTINGS_KEY);
  return raw ? (JSON.parse(raw) as Settings) : null;
}

export function exportAll(): string {
  const dump: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(DAY_PREFIX) || k === SETTINGS_KEY) dump[k] = localStorage.getItem(k)!;
  }
  return JSON.stringify({ version: 1, data: dump }, null, 2);
}

export function importAll(json: string): void {
  const parsed = JSON.parse(json) as { version: number; data: Record<string, string> };
  for (const [k, v] of Object.entries(parsed.data)) safeSet(k, v);
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/persistence/storage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/persistence/storage.ts src/persistence/storage.test.ts
git commit -m "feat(persistence): localStorage day archive and backup export/import"
```

---

## Task 6: constants — 6.0 palette and default skeleton

**Files:**
- Create: `src/constants.ts`

- [ ] **Step 1: Implement (no test — pure data)**

Create `src/constants.ts`:
```ts
import { createBlock, type Block, type Settings } from './core/model';

// 6.0 category colors (sampled from the template).
export const CATEGORY = {
  sleep: '#ffe08a',
  meal: '#ffd56b',
  routineRed: '#e0492f',
  routineGreen: '#4f7d4f',
  routineBlue: '#3f6fd0',
  recharge: '#f6b89e',
  relax: '#cfe0d6',
  anki: '#fbe3d4',
} as const;

// Vibrant, print-friendly palette for Todoist/manual task blocks.
// Chosen to contrast with the muted skeleton colors above.
export const TASK_PALETTE = [
  '#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93',
  '#ff924c', '#52a675', '#c5283d', '#2ec4b6', '#e36bae',
];

const h = (n: number) => n * 60;

export const DEFAULT_SKELETON: Block[] = [
  createBlock({ label: 'Spánek', startMin: h(6), endMin: h(7), colStart: 0, colSpan: 4, color: CATEGORY.sleep, source: 'skeleton' }),
  createBlock({ label: 'Ranní rutina', startMin: h(7), endMin: h(8) + 30, colStart: 0, colSpan: 3, color: CATEGORY.routineRed, source: 'skeleton' }),
  createBlock({ label: 'Snídaně', startMin: h(7), endMin: h(8), colStart: 3, colSpan: 1, color: CATEGORY.meal, source: 'skeleton' }),
  createBlock({ label: 'Oběd', startMin: h(12), endMin: h(13), colStart: 0, colSpan: 3, color: CATEGORY.meal, source: 'skeleton' }),
  createBlock({ label: 'Večeře', startMin: h(18), endMin: h(19), colStart: 0, colSpan: 3, color: CATEGORY.meal, source: 'skeleton' }),
  createBlock({ label: 'Večerní rutina', startMin: h(20), endMin: h(21), colStart: 0, colSpan: 3, color: CATEGORY.routineGreen, source: 'skeleton' }),
  createBlock({ label: 'Noční rutina', startMin: h(22), endMin: h(23), colStart: 0, colSpan: 3, color: CATEGORY.routineBlue, source: 'skeleton' }),
  createBlock({ label: 'Spánek', startMin: h(23), endMin: h(23) + 59, colStart: 0, colSpan: 4, color: CATEGORY.sleep, source: 'skeleton' }),
];

export const DEFAULT_SETTINGS: Settings = {
  skeleton: DEFAULT_SKELETON,
  categories: Object.entries(CATEGORY).map(([name, color]) => ({ name, color })),
  taskPalette: TASK_PALETTE,
  deselectedCalendars: [],
};
```

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/constants.ts
git commit -m "feat: 6.0 palette and default skeleton constants"
```

---

## Task 7: store — Zustand planner store

The store owns the open `DayDoc`, the `Settings`, selection, and the derived color map. Every mutation runs through `core/model`, recomputes colors, and autosaves.

**Files:**
- Create: `src/store/usePlanner.ts`, `src/store/usePlanner.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/store/usePlanner.test.ts`:
```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { usePlanner } from './usePlanner';
import { loadDay } from '../persistence/storage';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('usePlanner', () => {
  it('opens a date, cloning the skeleton', () => {
    expect(usePlanner.getState().doc?.blocks.length).toBeGreaterThan(0);
  });

  it('addManualBlock adds and autosaves', () => {
    usePlanner.getState().addManualBlock({ startMin: 540, colStart: 0 });
    const doc = usePlanner.getState().doc!;
    expect(doc.blocks.some((b) => b.source === 'manual')).toBe(true);
    expect(loadDay('2026-06-03')?.blocks.length).toBe(doc.blocks.length); // persisted
  });

  it('recomputes colors after add', () => {
    usePlanner.getState().addManualBlock({ startMin: 540, colStart: 0 });
    const id = usePlanner.getState().doc!.blocks.find((b) => b.source === 'manual')!.id;
    expect(usePlanner.getState().colorMap[id]).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/store/usePlanner.test.ts`
Expected: FAIL — './usePlanner' missing.

- [ ] **Step 3: Implement**

Create `src/store/usePlanner.ts`:
```ts
import { create } from 'zustand';
import {
  addBlock, createBlock, deleteBlock, moveBlock, newDay, resizeBlock, updateBlock,
  type Block, type DayDoc, type Settings,
} from '../core/model';
import { assignColors } from '../core/colors';
import { DEFAULT_SETTINGS } from '../constants';
import { loadDay, loadSettings, saveDay, saveSettings } from '../persistence/storage';

interface PlannerState {
  doc: DayDoc | null;
  settings: Settings;
  selectedId: string | null;
  colorMap: Record<string, string>;
  openDate: (date: string) => void;
  select: (id: string | null) => void;
  addManualBlock: (at: { startMin: number; colStart: number }) => void;
  move: (id: string, to: { startMin: number; colStart: number }) => void;
  resize: (id: string, edges: Parameters<typeof resizeBlock>[2]) => void;
  edit: (id: string, patch: Partial<Block>) => void;
  remove: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  setRange: (startHour: number, endHour: number) => void;
  setText: (patch: { title?: string; quote?: string }) => void;
}

function recolor(doc: DayDoc, settings: Settings): Record<string, string> {
  return assignColors(doc.blocks, settings.taskPalette);
}

function commit(set: (s: Partial<PlannerState>) => void, doc: DayDoc, settings: Settings) {
  saveDay(doc);
  set({ doc, colorMap: recolor(doc, settings) });
}

export const usePlanner = create<PlannerState>((set, get) => ({
  doc: null,
  settings: loadSettings() ?? DEFAULT_SETTINGS,
  selectedId: null,
  colorMap: {},

  openDate: (date) => {
    const settings = get().settings;
    const doc = loadDay(date) ?? newDay(date, settings);
    saveDay(doc);
    set({ doc, selectedId: null, colorMap: recolor(doc, settings) });
  },

  select: (id) => set({ selectedId: id }),

  addManualBlock: (at) => {
    const { doc, settings } = get();
    if (!doc) return;
    const block = createBlock({
      label: 'New', startMin: at.startMin, endMin: at.startMin + 30,
      colStart: at.colStart, colSpan: 2, color: settings.taskPalette[0], source: 'manual',
    });
    commit(set, addBlock(doc, block), settings);
    set({ selectedId: block.id });
  },

  move: (id, to) => {
    const { doc, settings } = get();
    if (doc) commit(set, moveBlock(doc, id, to), settings);
  },

  resize: (id, edges) => {
    const { doc, settings } = get();
    if (doc) commit(set, resizeBlock(doc, id, edges), settings);
  },

  edit: (id, patch) => {
    const { doc, settings } = get();
    if (doc) commit(set, updateBlock(doc, id, patch), settings);
  },

  remove: (id) => {
    const { doc, settings } = get();
    if (doc) commit(set, deleteBlock(doc, id), settings);
    set({ selectedId: null });
  },

  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    saveSettings(settings);
    const doc = get().doc;
    set({ settings, colorMap: doc ? recolor(doc, settings) : {} });
  },

  setRange: (startHour, endHour) => {
    const { doc, settings } = get();
    if (doc) commit(set, { ...doc, startHour, endHour }, settings);
  },

  setText: (patch) => {
    const { doc, settings } = get();
    if (doc) commit(set, { ...doc, ...patch }, settings);
  },
}));
```

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/store/usePlanner.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/store/usePlanner.ts src/store/usePlanner.test.ts
git commit -m "feat(store): Zustand planner store with autosave and recolor"
```

---

## Task 8: Planner grid rendering

Render the A4 page: title, date line, quote, and the hour grid with four columns plus faint 7.5-min mid-ticks. Blocks are absolutely positioned over the grid. Geometry: each hour row is a fixed pixel height `ROW_H`; a block's top = `(startMin - startHour*60)/60 * ROW_H`; height = `(endMin-startMin)/60 * ROW_H`; left = `colStart/4 * gridWidth`; width = `colSpan/4 * gridWidth`.

**Files:**
- Create: `src/ui/Planner.tsx`, `src/ui/planner.css`, `src/ui/BlockView.tsx`, `src/ui/Planner.test.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/ui/Planner.test.tsx`:
```tsx
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('Planner', () => {
  it('renders the title and hour labels', () => {
    render(<Planner />);
    expect(screen.getByText('Timeboxing')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('23')).toBeInTheDocument();
  });

  it('renders a block label from the skeleton', () => {
    render(<Planner />);
    expect(screen.getAllByText('Spánek').length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/ui/Planner.test.tsx`
Expected: FAIL — './Planner' missing.

- [ ] **Step 3: Implement the grid CSS**

Create `src/ui/planner.css`:
```css
:root { --row-h: 34px; --label-w: 34px; }
.page { width: 210mm; min-height: 297mm; background: #fff; color: #111;
  font-family: Georgia, 'Times New Roman', serif; padding: 12mm 10mm; box-sizing: border-box; margin: 0 auto; }
.page__title { text-align: center; }
.page__title span { border: 2px solid #111; padding: 2px 14px; font-weight: 700;
  font-family: 'Courier New', monospace; font-size: 22px; }
.page__date { text-align: center; letter-spacing: 2px; margin-top: 6px; color: #333; }
.page__quote { text-align: center; font-style: italic; font-size: 13px; margin: 6px 0 14px; }
.colhead { display: flex; padding-left: var(--label-w); font-size: 11px; color: #999; }
.colhead > div { flex: 1; }
.colhead .mid { color: #ccc; }
.grid { position: relative; border: 2px solid #111; }
.grid__row { display: flex; height: var(--row-h); border-bottom: 1px solid #111; }
.grid__row:last-child { border-bottom: none; }
.grid__hour { width: var(--label-w); display: flex; align-items: center; justify-content: center;
  font-weight: 700; border-right: 2px solid #111; }
.grid__cells { position: relative; flex: 1; }
.grid__cells .col { position: absolute; top: 0; bottom: 0; border-right: 1px solid #ddd; }
.grid__cells .col.mid { border-right: 1px dotted #e8e8e8; }
.blocks { position: absolute; top: 0; left: var(--label-w); right: 0; bottom: 0; pointer-events: none; }
.blocks > * { pointer-events: auto; }
```

- [ ] **Step 4: Implement BlockView (minimal render — interactions added in Task 9)**

Create `src/ui/BlockView.tsx`:
```tsx
import type { Block } from '../core/model';
import { usePlanner } from '../store/usePlanner';

interface Props { block: Block; startHour: number; rowH: number; totalMin: number; }

export function BlockView({ block, startHour, rowH }: Props) {
  const color = usePlanner((s) => s.colorMap[block.id] ?? block.color);
  const top = ((block.startMin - startHour * 60) / 60) * rowH;
  const height = ((block.endMin - block.startMin) / 60) * rowH;
  const left = (block.colStart / 4) * 100;
  const width = (block.colSpan / 4) * 100;
  return (
    <div
      style={{
        position: 'absolute', top, height, left: `${left}%`, width: `${width}%`,
        background: color, fontStyle: 'italic', fontSize: 12, overflow: 'hidden',
        boxSizing: 'border-box', padding: '1px 4px',
      }}
    >
      {block.label}
    </div>
  );
}
```

- [ ] **Step 5: Implement Planner**

Create `src/ui/Planner.tsx`:
```tsx
import { usePlanner } from '../store/usePlanner';
import { BlockView } from './BlockView';
import './planner.css';

const ROW_H = 34; // keep in sync with --row-h

export function Planner() {
  const doc = usePlanner((s) => s.doc);
  if (!doc) return null;
  const hours: number[] = [];
  for (let h = doc.startHour; h <= doc.endHour; h++) hours.push(h);
  const totalMin = (doc.endHour - doc.startHour + 1) * 60;
  const gridHeight = hours.length * ROW_H;

  return (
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
            <BlockView key={b.id} block={b} startHour={doc.startHour} rowH={ROW_H} totalMin={totalMin} />
          ))}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Wire into App**

Replace `src/App.tsx`:
```tsx
import { useEffect } from 'react';
import { usePlanner } from './store/usePlanner';
import { Planner } from './ui/Planner';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  const openDate = usePlanner((s) => s.openDate);
  useEffect(() => { openDate(today()); }, [openDate]);
  return <Planner />;
}
```

- [ ] **Step 7: Run tests + dev**

Run: `npx vitest run src/ui/Planner.test.tsx`
Expected: PASS.
Run: `npm run dev` and confirm the planner renders with skeleton blocks.

- [ ] **Step 8: Commit**

```bash
git add src/ui/Planner.tsx src/ui/planner.css src/ui/BlockView.tsx src/ui/Planner.test.tsx src/App.tsx
git commit -m "feat(ui): A4 planner grid with skeleton blocks"
```

---

## Task 9: Block selection, move, resize via pointer

Add pointer interactions to `BlockView`: click selects; dragging the body moves; dragging edge handles resizes. Convert pixel deltas to minutes (`deltaMin = deltaY / rowH * 60`) and columns (`deltaCol = round(deltaX / cellWidth)`), then call store `move`/`resize` (which snap).

**Files:**
- Modify: `src/ui/BlockView.tsx`
- Create: `src/ui/BlockView.test.tsx`

- [ ] **Step 1: Write the failing test (selection)**

Create `src/ui/BlockView.test.tsx`:
```tsx
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('BlockView interactions', () => {
  it('clicking a block selects it', async () => {
    render(<Planner />);
    const block = screen.getAllByText('Spánek')[0];
    await userEvent.click(block);
    expect(usePlanner.getState().selectedId).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/ui/BlockView.test.tsx`
Expected: FAIL — block has no click-to-select yet.

- [ ] **Step 3: Implement interactions**

Replace `src/ui/BlockView.tsx`:
```tsx
import { useRef } from 'react';
import type { Block } from '../core/model';
import { usePlanner } from '../store/usePlanner';

interface Props { block: Block; startHour: number; rowH: number; totalMin: number; }

type Mode = 'move' | 'n' | 's' | 'e' | 'w';

export function BlockView({ block, startHour, rowH }: Props) {
  const color = usePlanner((s) => s.colorMap[block.id] ?? block.color);
  const selected = usePlanner((s) => s.selectedId === block.id);
  const select = usePlanner((s) => s.select);
  const move = usePlanner((s) => s.move);
  const resize = usePlanner((s) => s.resize);
  const edit = usePlanner((s) => s.edit);
  const ref = useRef<HTMLDivElement>(null);

  const top = ((block.startMin - startHour * 60) / 60) * rowH;
  const height = ((block.endMin - block.startMin) / 60) * rowH;
  const left = (block.colStart / 4) * 100;
  const width = (block.colSpan / 4) * 100;

  function startDrag(mode: Mode, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    select(block.id);
    const startX = e.clientX, startY = e.clientY;
    const cellW = (ref.current?.parentElement?.clientWidth ?? 1) / 4;
    const origin = { ...block };

    function onMove(ev: PointerEvent) {
      const dMin = ((ev.clientY - startY) / rowH) * 60;
      const dCol = Math.round((ev.clientX - startX) / cellW);
      if (mode === 'move') {
        move(block.id, { startMin: origin.startMin + dMin, colStart: origin.colStart + dCol });
      } else if (mode === 'n') {
        resize(block.id, { startMin: origin.startMin + dMin });
      } else if (mode === 's') {
        resize(block.id, { endMin: origin.endMin + dMin });
      } else if (mode === 'e') {
        resize(block.id, { colSpan: origin.colSpan + dCol });
      } else if (mode === 'w') {
        resize(block.id, { colStart: origin.colStart + dCol, colSpan: origin.colSpan - dCol });
      }
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const handle = (cursor: string, extra: React.CSSProperties): React.CSSProperties => ({
    position: 'absolute', cursor, ...extra,
  });

  return (
    <div
      ref={ref}
      onPointerDown={(e) => startDrag('move', e)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const next = window.prompt('Label', block.label);
        if (next != null) edit(block.id, { label: next });
      }}
      style={{
        position: 'absolute', top, height, left: `${left}%`, width: `${width}%`,
        background: color, fontStyle: 'italic', fontSize: 12, overflow: 'hidden',
        boxSizing: 'border-box', padding: '1px 4px', cursor: 'move',
        outline: selected ? '2px solid #111' : 'none',
      }}
    >
      {block.label}
      {selected && (
        <>
          <div onPointerDown={(e) => startDrag('n', e)} style={handle('ns-resize', { top: 0, left: 0, right: 0, height: 5 })} />
          <div onPointerDown={(e) => startDrag('s', e)} style={handle('ns-resize', { bottom: 0, left: 0, right: 0, height: 5 })} />
          <div onPointerDown={(e) => startDrag('w', e)} style={handle('ew-resize', { top: 0, bottom: 0, left: 0, width: 5 })} />
          <div onPointerDown={(e) => startDrag('e', e)} style={handle('ew-resize', { top: 0, bottom: 0, right: 0, width: 5 })} />
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/ui/BlockView.test.tsx`
Expected: PASS.

- [ ] **Step 5: Manual check**

Run: `npm run dev`. Click a block (outline appears), drag body to move, drag edges to resize, double-click to rename. Confirm snapping to 15-min and columns.

- [ ] **Step 6: Commit**

```bash
git add src/ui/BlockView.tsx src/ui/BlockView.test.tsx
git commit -m "feat(ui): select, move, resize, and rename blocks with pointer handles"
```

---

## Task 10: Toolbar — date nav, add block, delete, print

**Files:**
- Create: `src/ui/Toolbar.tsx`, `src/ui/Toolbar.test.tsx`, `src/ui/SettingsDialog.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/ui/Toolbar.test.tsx`:
```tsx
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toolbar } from './Toolbar';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

describe('Toolbar', () => {
  it('navigates to the next day', async () => {
    render(<Toolbar />);
    await userEvent.click(screen.getByLabelText('Next day'));
    expect(usePlanner.getState().doc?.date).toBe('2026-06-04');
  });

  it('adds a block', async () => {
    render(<Toolbar />);
    const before = usePlanner.getState().doc!.blocks.length;
    await userEvent.click(screen.getByText('Add block'));
    expect(usePlanner.getState().doc!.blocks.length).toBe(before + 1);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/ui/Toolbar.test.tsx`
Expected: FAIL — './Toolbar' missing.

- [ ] **Step 3: Implement Toolbar**

Create `src/ui/Toolbar.tsx`:
```tsx
import { usePlanner } from '../store/usePlanner';

function addDays(date: string, delta: number): string {
  const d = new Date(date + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function Toolbar({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const doc = usePlanner((s) => s.doc);
  const openDate = usePlanner((s) => s.openDate);
  const addManualBlock = usePlanner((s) => s.addManualBlock);
  const remove = usePlanner((s) => s.remove);
  const selectedId = usePlanner((s) => s.selectedId);
  if (!doc) return null;

  return (
    <div className="toolbar no-print" style={{ display: 'flex', gap: 8, padding: 8, alignItems: 'center' }}>
      <button aria-label="Previous day" onClick={() => openDate(addDays(doc.date, -1))}>◀</button>
      <input type="date" value={doc.date} onChange={(e) => openDate(e.target.value)} />
      <button aria-label="Next day" onClick={() => openDate(addDays(doc.date, 1))}>▶</button>
      <button onClick={() => addManualBlock({ startMin: doc.startHour * 60, colStart: 0 })}>Add block</button>
      <button disabled={!selectedId} onClick={() => selectedId && remove(selectedId)}>Delete</button>
      <button onClick={() => window.print()}>Print</button>
      {onOpenSettings && <button onClick={onOpenSettings}>⚙ Settings</button>}
    </div>
  );
}
```

- [ ] **Step 4: Create a minimal SettingsDialog so App compiles (Task 11 expands it)**

Create `src/ui/SettingsDialog.tsx`:
```tsx
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="no-print" role="dialog" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.3)' }}>
      <div style={{ background: '#fff', maxWidth: 480, margin: '40px auto', padding: 20 }}>
        <h3>Settings</h3>
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Wire into App + keyboard delete**

Replace `src/App.tsx`:
```tsx
import { useEffect, useState } from 'react';
import { usePlanner } from './store/usePlanner';
import { Planner } from './ui/Planner';
import { Toolbar } from './ui/Toolbar';
import { SettingsDialog } from './ui/SettingsDialog';

function today(): string { return new Date().toISOString().slice(0, 10); }

export default function App() {
  const openDate = usePlanner((s) => s.openDate);
  const selectedId = usePlanner((s) => s.selectedId);
  const remove = usePlanner((s) => s.remove);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => { openDate(today()); }, [openDate]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId
          && !(e.target as HTMLElement).matches('input,textarea')) {
        remove(selectedId);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, remove]);

  return (
    <div>
      <Toolbar onOpenSettings={() => setSettingsOpen(true)} />
      <Planner />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
```

- [ ] **Step 6: Run tests**

Run: `npx vitest run src/ui/Toolbar.test.tsx`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/ui/Toolbar.tsx src/ui/Toolbar.test.tsx src/ui/SettingsDialog.tsx src/App.tsx
git commit -m "feat(ui): toolbar with date nav, add/delete block, print"
```

---

## Task 11: Settings dialog — range, title, quote, backup

**Files:**
- Modify: `src/ui/SettingsDialog.tsx`
- Create: `src/ui/SettingsDialog.test.tsx`

(Store actions `setRange`/`setText` were already added in Task 7.)

- [ ] **Step 1: Write the failing test**

Create `src/ui/SettingsDialog.test.tsx`:
```tsx
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsDialog } from './SettingsDialog';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

describe('SettingsDialog', () => {
  it('edits the start hour', async () => {
    render(<SettingsDialog onClose={() => {}} />);
    const start = screen.getByLabelText('Start hour');
    await userEvent.clear(start);
    await userEvent.type(start, '5');
    expect(usePlanner.getState().doc?.startHour).toBe(5);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/ui/SettingsDialog.test.tsx`
Expected: FAIL — no "Start hour" field yet.

- [ ] **Step 3: Implement the dialog**

Replace `src/ui/SettingsDialog.tsx`:
```tsx
import { usePlanner } from '../store/usePlanner';
import { exportAll, importAll } from '../persistence/storage';

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const doc = usePlanner((s) => s.doc);
  const setRange = usePlanner((s) => s.setRange);
  const setText = usePlanner((s) => s.setText);
  const openDate = usePlanner((s) => s.openDate);
  if (!doc) return null;

  function download() {
    const blob = new Blob([exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'timeboprint-backup.json';
    a.click();
  }
  async function upload(file: File) {
    importAll(await file.text());
    openDate(doc!.date); // reload current day from restored data
  }

  return (
    <div className="no-print" role="dialog" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.3)' }}>
      <div style={{ background: '#fff', maxWidth: 480, margin: '40px auto', padding: 20 }}>
        <h3>Settings</h3>

        <label>Start hour <input aria-label="Start hour" type="number" min={0} max={23}
          value={doc.startHour} onChange={(e) => setRange(Number(e.target.value), doc.endHour)} /></label>
        <br />
        <label>End hour <input aria-label="End hour" type="number" min={0} max={23}
          value={doc.endHour} onChange={(e) => setRange(doc.startHour, Number(e.target.value))} /></label>
        <br />
        <label>Title <input value={doc.title} onChange={(e) => setText({ title: e.target.value })} /></label>
        <br />
        <label>Quote <textarea value={doc.quote} onChange={(e) => setText({ quote: e.target.value })} /></label>

        <hr />
        <button onClick={download}>Export backup</button>
        <input aria-label="Import backup" type="file" accept="application/json"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />

        <hr />
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/ui/SettingsDialog.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ui/SettingsDialog.tsx src/ui/SettingsDialog.test.tsx
git commit -m "feat(ui): settings dialog (range/title/quote/backup)"
```

---

## Task 12: Print stylesheet — exact A4 output

**Files:**
- Create: `src/ui/print.css`
- Modify: `src/main.tsx` (import print.css)

- [ ] **Step 1: Implement print rules**

Create `src/ui/print.css`:
```css
@media print {
  @page { size: A4 portrait; margin: 0; }
  body { margin: 0; }
  .no-print, .toolbar { display: none !important; }
  .page { width: 210mm; height: 297mm; margin: 0; box-shadow: none; }
  /* Force background colors to print */
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  /* Hide selection outlines and resize handles in print */
  .blocks > * { outline: none !important; }
}
@media screen {
  body { background: #e9e9e9; }
  .page { box-shadow: 0 2px 12px rgba(0,0,0,.2); margin: 12px auto; }
}
```

- [ ] **Step 2: Import it globally**

In `src/main.tsx`, add `import './ui/print.css';` after the existing imports.

- [ ] **Step 3: Manual verification**

Run: `npm run dev`, press Ctrl+P. In the print preview confirm: A4 portrait, no toolbar, block background colors visible, grid fills the page, fonts match the 6.0 look. Save as PDF and compare side-by-side with `Timeboxing 6.0.pdf`.

- [ ] **Step 4: Commit**

```bash
git add src/ui/print.css src/main.tsx
git commit -m "feat(ui): print stylesheet for exact A4 output"
```

---

## Task 13: README with setup + integrations placeholder

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write the README**

Create `README.md` documenting: prerequisites (Node 18+), `npm install`, `npm run dev`, `npm run test`, how to print (Ctrl+P → Save as PDF), where data is stored (browser localStorage; use Settings → Export backup regularly), and a placeholder section "Integrations (coming in later plans)" noting the Todoist token and the Google Cloud OAuth client setup will be documented when those land.

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: setup and usage README"
```

---

## Final verification

- [ ] Run the whole suite: `npm run test` — all green.
- [ ] `npx tsc --noEmit` — no type errors.
- [ ] `npm run dev` — create/move/resize/recolor/delete/rename blocks; navigate dates; reload page and confirm the day persists; export a backup; print to PDF and compare with the 6.0 template.

---

## Self-review notes (author)

- **Spec coverage:** platform/local web app (Task 1), configurable range (Tasks 7/11), 15-min snap with drawn 7.5 ticks (Tasks 2/8), one editable skeleton (Tasks 6/7), graph-coloring no-touch (Task 4), date archive + backup (Tasks 5/11), print (Task 12), fail-soft storage (Task 5), error handling = storage try/catch + integrations deferred. Todoist/Calendar are explicitly deferred to Plans 2 and 3 — the spec's `integrations/*` interfaces are not built here by design.
- **Deferred from spec by intent:** ● ● ● connector dots (visual polish), Todoist integration, Google Calendar integration, full skeleton editor UI (the skeleton is editable as data via backup import; a dedicated in-app skeleton editor can be added with the Todoist plan if needed).
- **Type consistency:** `Block`/`DayDoc`/`Settings` defined once in `core/model.ts`; `resizeBlock` edge object `{startMin?,endMin?,colStart?,colSpan?}` reused identically in store `resize` and `BlockView`; `colorMap` keyed by block id throughout; `move` signature `{startMin,colStart}` consistent across store and BlockView; `setRange`/`setText` defined in Task 7 and consumed in Task 11.
- **Note on skeleton editing:** v1 ships the skeleton as a constant + per-day editing of its block instances. A dedicated "edit the default skeleton" UI is intentionally minimal here (YAGNI); revisit after integrations.
```
