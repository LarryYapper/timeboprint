/**
 * Page budgeting for the printed sheet.
 *
 * The sheet is a single fixed A4 page, so every millimetre the legend does not
 * use is a millimetre the hour rows can have. Taller rows are the point: the
 * sheet is meant to be read from across the room, not held at arm's length.
 * Barcode height is the flexible term — a CODE128 at X=0.25mm still scans on a
 * handheld laser well below the 9mm we print when space is free — so it gets
 * traded for row height once tasks start filling the legend.
 */

import { X_DIM_MM, QUIET_MODULES } from './barcode';

const PX_PER_MM = 96 / 25.4; // CSS px per mm (1 CSS px = 1/96 inch)

/**
 * JsBarcode draws the quiet zone as an SVG margin on every side, so a rendered
 * barcode is this much taller than its nominal height. Omitting it under-counts
 * each legend row by ~19px, which is enough to push a busy sheet onto page two.
 */
const BAR_MARGIN_PX = QUIET_MODULES * X_DIM_MM * PX_PER_MM;

/** A4 height minus the .page top+bottom padding (see planner.css). */
export const CONTENT_H = (297 - 2 * 9) * PX_PER_MM;

// Heights of the fixed furniture above and around the grid.
const HEADER_PX = 132;        // title + rule + date line + quote + column head
const BIRTHDAY_PX = 18;       // optional birthday line under the title
const LEGEND_TITLE_PX = 22;
const LEGEND_LABEL_PX = 11;   // the single-line "#n label" above each barcode
const LEGEND_ROW_GAP = 4;

export const ROW_H_MIN = 34;  // never squeeze below the original density
export const ROW_H_MAX = 68;  // beyond this the grid looks stretched, not legible
const ROW_H_TARGET = 46;      // comfortable across-the-room reading

/**
 * Legend columns are NOT a free variable: a CODE128 of a 16-char Todoist id is
 * ~58mm wide at X=0.25mm whatever the column count, so the 196mm content width
 * fits exactly three. Packing in more makes neighbouring barcodes overlap and
 * eat each other's quiet zones, which stops them scanning altogether. Must stay
 * in step with the 62mm minmax in planner.css.
 */
export const LEGEND_COLS = 3;

/**
 * Barcode heights, roomiest first — the one dimension that is genuinely free.
 * The first that still affords ROW_H_TARGET wins; if none does, the shortest
 * does, so rows stay as tall as the page allows.
 */
const BAR_HEIGHTS_MM: readonly number[] = [9, 8, 6.5];

export interface PageFit {
  rowH: number;       // px per hour row
  barMm: number;      // legend barcode height
  legendCols: number; // legend columns (always LEGEND_COLS; see above)
}

export interface FitInput {
  hourCount: number;
  legendEntries: number;
  hasBirthdays?: boolean;
}

export function legendHeight(entries: number, cols: number, barMm: number): number {
  if (entries === 0) return 0;
  const rows = Math.ceil(entries / cols);
  const barPx = barMm * PX_PER_MM + 2 * BAR_MARGIN_PX;
  return LEGEND_TITLE_PX + rows * (LEGEND_LABEL_PX + barPx + LEGEND_ROW_GAP);
}

export function fitPage({ hourCount, legendEntries, hasBirthdays = false }: FitInput): PageFit {
  const fixed = HEADER_PX + (hasBirthdays ? BIRTHDAY_PX : 0);

  const rowHFor = (barMm: number) => {
    const free = CONTENT_H - fixed - legendHeight(legendEntries, LEGEND_COLS, barMm);
    return Math.min(ROW_H_MAX, Math.max(ROW_H_MIN, Math.floor(free / hourCount)));
  };

  for (const barMm of BAR_HEIGHTS_MM) {
    const rowH = rowHFor(barMm);
    if (rowH >= ROW_H_TARGET) return { rowH, barMm, legendCols: LEGEND_COLS };
  }
  const shortest = BAR_HEIGHTS_MM[BAR_HEIGHTS_MM.length - 1];
  return { rowH: rowHFor(shortest), barMm: shortest, legendCols: LEGEND_COLS };
}
