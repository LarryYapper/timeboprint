import { X_DIM_MM, QUIET_MODULES } from './barcode';

const PX_PER_MM = 96 / 25.4; // CSS px per mm (1 CSS px = 1/96 inch)
const BAR_MARGIN_PX = QUIET_MODULES * X_DIM_MM * PX_PER_MM;

/** A4 height minus the .page top+bottom padding (see planner.css). */
export const CONTENT_H = (297 - 2 * 9) * PX_PER_MM;

const HEADER_PX = 78;
const BIRTHDAY_PX = 18;
const ALLDAY_STRIP_PX = 24;
const LEGEND_TITLE_PX = 22;
const LEGEND_LABEL_PX = 11;
const LEGEND_ROW_GAP = 4;

export const ROW_H_MIN = 34;
export const ROW_H_MAX = 68;
const ROW_H_TARGET = 46;

export const LEGEND_COLS = 3;

const BAR_HEIGHTS_MM: readonly number[] = [7, 6, 5.5];

export interface PageFit {
  rowH: number;
  barMm: number;
  legendCols: number;
}

export interface FitInput {
  hourCount: number;
  legendEntries: number;
  hasBirthdays?: boolean;
  birthdayTiers?: number;
  hasAllDayEvents?: boolean;
  hasTvShows?: boolean;
}

export function legendHeight(entries: number, cols: number, barMm: number): number {
  if (entries === 0) return 0;
  const rows = Math.ceil(entries / cols);
  const barPx = barMm * PX_PER_MM + 2 * BAR_MARGIN_PX;
  return LEGEND_TITLE_PX + rows * (LEGEND_LABEL_PX + barPx + LEGEND_ROW_GAP);
}

export function fitPage({
  hourCount,
  legendEntries,
  hasBirthdays = false,
  birthdayTiers,
  hasAllDayEvents = false,
  hasTvShows = false,
}: FitInput): PageFit {
  const safeHours = Math.max(1, hourCount);
  const bdayCount = birthdayTiers != null ? birthdayTiers : (hasBirthdays ? 1 : 0);
  const leftPx = HEADER_PX + bdayCount * BIRTHDAY_PX + (hasAllDayEvents ? ALLDAY_STRIP_PX : 0);
  const fixed = hasTvShows ? Math.max(leftPx, 126) : leftPx;

  const rowHFor = (barMm: number) => {
    const free = CONTENT_H - fixed - legendHeight(legendEntries, LEGEND_COLS, barMm);
    return Math.min(ROW_H_MAX, Math.max(ROW_H_MIN, Math.floor((free / safeHours) * 10) / 10));
  };

  for (const barMm of BAR_HEIGHTS_MM) {
    const rowH = rowHFor(barMm);
    if (rowH >= ROW_H_TARGET) return { rowH, barMm, legendCols: LEGEND_COLS };
  }
  const shortest = BAR_HEIGHTS_MM[BAR_HEIGHTS_MM.length - 1];
  return { rowH: rowHFor(shortest), barMm: shortest, legendCols: LEGEND_COLS };
}
