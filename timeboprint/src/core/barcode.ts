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
