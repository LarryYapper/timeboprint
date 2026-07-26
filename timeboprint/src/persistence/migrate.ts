import { nanoid } from 'nanoid';
import type { Block, DayDoc, Settings } from '../core/model';
import { TASK_PALETTE } from '../constants';

// Idempotent color refresh on load. The palette has gone through two prior
// generations (earthy editorial, then vibrant) before settling on colors lifted
// from the original paper Timeboxing sheet (see constants.ts). Persisted settings
// and day docs still carry the older hex values in skeleton/category block colors
// and the saved task palette, and recolor() only repaints task blocks — so
// skeleton blocks would keep an old palette forever. We map any known prior
// category color to its paper-sheet replacement, and swap a recognised prior task
// palette for the current one. Current values are never keys here, so re-running
// on every load is a no-op once migrated.

// Category fills only (sleep, meal, routineRed/Green/Blue, recharge, relax, anki).
// Keys are unique across both prior generations, so a single map is unambiguous.
const CATEGORY_REMAP: Record<string, string> = {
  // earthy generation -> paper
  '#efe7d4': '#f5c443', '#e3cd9a': '#fbdd87', '#b86a48': '#df4a33', '#5f7d5c': '#4f8c52',
  '#4a6076': '#3f63d6', '#dcb89a': '#f8c9b1', '#cdd6c5': '#d7e3dc', '#e7d8c4': '#f8e7d7',
  // vibrant generation -> paper
  '#a5d8ff': '#f5c443', '#ffc078': '#fbdd87', '#ff6b6b': '#df4a33', '#51cf66': '#4f8c52',
  '#4dabf7': '#3f63d6', '#ffd43b': '#f8c9b1', '#63e6be': '#d7e3dc', '#da77f2': '#f8e7d7',
};

// Recognised prior task palettes, replaced wholesale by the current TASK_PALETTE.
// Element-wise remap can't be used here because some palette stops collide with
// category fills (e.g. vibrant green #51cf66), which must map differently.
const PRIOR_TASK_PALETTES: readonly string[][] = [
  ['#c45b3c', '#d99a3f', '#7a8c4f', '#3f7c87', '#8a6a78', '#b0613a', '#4f7d63', '#a8453f', '#5a7088', '#9c6a7a'],
  ['#ff6b6b', '#ff922b', '#fcc419', '#94d82d', '#51cf66', '#20c997', '#22b8cf', '#4dabf7', '#9775fa', '#f06595'],
];

function remap(color: string): string {
  return CATEGORY_REMAP[color.toLowerCase()] ?? color;
}

function remapBlock(b: Block): Block {
  const color = remap(b.color);
  // Legacy skeleton sleep ended at HH:59 (e.g. 23:59) and so never reached the
  // right edge of its hour row. Snap such ends up to the full hour. Manual/todoist
  // ends are 15-min snapped, so endMin %60===59 only ever matches old skeleton.
  const endMin = b.source === 'skeleton' && b.endMin % 60 === 59 ? b.endMin + 1 : b.endMin;
  // Heal blocks saved without an id (an old applySkeleton bug serialised id:undefined,
  // which JSON drops): identical ids collapsed the colour/segment maps and painted
  // every block over the whole grid. Give each a fresh id so it renders on its own.
  const id = b.id || nanoid();
  if (id === b.id && color === b.color && endMin === b.endMin) return b;
  return { ...b, id, color, endMin };
}

function migrateTaskPalette(palette: string[] | undefined): string[] | undefined {
  if (!palette) return palette;
  const lower = palette.map((c) => c.toLowerCase());
  const isPrior = PRIOR_TASK_PALETTES.some(
    (p) => p.length === lower.length && p.every((c, i) => c === lower[i]),
  );
  return isPrior ? [...TASK_PALETTE] : palette;
}

export function migrateSettings(s: Settings): Settings {
  return {
    ...s,
    skeleton: s.skeleton?.map(remapBlock) ?? s.skeleton,
    categories: s.categories?.map((c) => ({ ...c, color: remap(c.color) })) ?? s.categories,
    taskPalette: migrateTaskPalette(s.taskPalette) ?? s.taskPalette,
  };
}

// Tray blocks are always default-sized (untimed tasks never carry a real Todoist
// duration). The default dropped from 30 to 15 min, so bring legacy 30-min tray
// tasks down to 15 on load; new imports are already 15.
function normalizeTrayDuration(b: Block): Block {
  return b.endMin - b.startMin === 30 ? { ...b, endMin: b.startMin + 15 } : b;
}

export function migrateDay(d: DayDoc): DayDoc {
  return {
    ...d,
    blocks: d.blocks?.map(remapBlock) ?? d.blocks,
    unscheduled: d.unscheduled?.map((b) => remapBlock(normalizeTrayDuration(b))) ?? d.unscheduled,
  };
}
