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
