import type { Block } from './model';
import { clamp, SNAP } from './time';

/** One rendered piece of a block within a single hour-row of the quarter grid. */
export interface Segment {
  blockId: string;
  rowIndex: number;   // 0-based from startHour
  leftPct: number;    // 0..100 across the row's 4 quarter columns
  widthPct: number;
  lane: number;       // vertical sub-lane within the row (for overlaps)
  laneCount: number;  // number of stacked lanes in this row
  isFirst: boolean;   // earliest segment of the block — render the label here
  isLast: boolean;    // latest segment — render the trailing resize handle here
}

const QUARTERS = 4;

interface Raw { blockId: string; rowIndex: number; qStart: number; qEnd: number; isFirst: boolean; isLast: boolean; }

/**
 * Lay blocks onto the quarter grid: vertical = hour rows, horizontal = 15-min quarters.
 * A block becomes one segment per hour it touches (so 7:00–8:30 = full row 7 + half of
 * row 8). Within a row, time-overlapping segments are stacked into sub-lanes so both show.
 */
export function layoutDay(blocks: Block[], startHour: number, endHour: number): Segment[] {
  const byRow = new Map<number, Raw[]>();

  for (const b of blocks) {
    if (b.endMin <= b.startMin) continue;
    const firstHour = Math.floor(b.startMin / 60);
    const lastHour = Math.ceil(b.endMin / 60) - 1;
    for (let h = firstHour; h <= lastHour; h++) {
      if (h < startHour || h > endHour) continue;
      const segStart = Math.max(b.startMin, h * 60);
      const segEnd = Math.min(b.endMin, (h + 1) * 60);
      if (segEnd <= segStart) continue;
      const raw: Raw = {
        blockId: b.id,
        rowIndex: h - startHour,
        qStart: (segStart - h * 60) / 15,
        qEnd: (segEnd - h * 60) / 15,
        isFirst: h === firstHour,
        isLast: h === lastHour,
      };
      const arr = byRow.get(raw.rowIndex);
      if (arr) arr.push(raw);
      else byRow.set(raw.rowIndex, [raw]);
    }
  }

  const out: Segment[] = [];
  for (const raws of byRow.values()) {
    // 1. Assign each block in the row a stable vertical lane via greedy interval coloring.
    const sorted = [...raws].sort((a, z) => a.qStart - z.qStart || a.qEnd - z.qEnd);
    const laneEnds: number[] = [];
    const laneOf = new Map<Raw, number>();
    for (const r of sorted) {
      let lane = laneEnds.findIndex((end) => end <= r.qStart);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(r.qEnd);
      } else {
        laneEnds[lane] = r.qEnd;
      }
      laneOf.set(r, lane);
    }

    // 2. Partition the row at all start/end breakpoints so non-overlapping portions
    //    fill the full row height and only overlapping slices split vertically.
    const pts = Array.from(new Set(sorted.flatMap((r) => [r.qStart, r.qEnd]))).sort((a, z) => a - z);
    const piecesByRaw = new Map<Raw, Array<{ qStart: number; qEnd: number; lane: number; laneCount: number }>>();
    for (const r of sorted) piecesByRaw.set(r, []);

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (b <= a) continue;
      const active = sorted
        .filter((r) => r.qStart <= a && r.qEnd >= b)
        .sort((x, y) => laneOf.get(x)! - laneOf.get(y)!);
      const sliceLaneCount = active.length;
      active.forEach((r, idx) => {
        const list = piecesByRaw.get(r)!;
        const prev = list[list.length - 1];
        if (prev && prev.qEnd === a && prev.lane === idx && prev.laneCount === sliceLaneCount) {
          prev.qEnd = b;
        } else {
          list.push({ qStart: a, qEnd: b, lane: idx, laneCount: sliceLaneCount });
        }
      });
    }

    for (const r of sorted) {
      const pieces = piecesByRaw.get(r)!;
      pieces.forEach((p, idx) => {
        out.push({
          blockId: r.blockId,
          rowIndex: r.rowIndex,
          leftPct: (p.qStart / QUARTERS) * 100,
          widthPct: ((p.qEnd - p.qStart) / QUARTERS) * 100,
          lane: p.lane,
          laneCount: p.laneCount,
          isFirst: r.isFirst && idx === 0,
          isLast: r.isLast && idx === pieces.length - 1,
        });
      });
    }
  }
  return out;
}

/** Pixel rectangle inside the blocks layer: top/height in px, left/width in percent. */
export interface Rect { top: number; height: number; left: number; width: number; }

/**
 * Do two segments of one block render as a single solid rectangle? Only when they sit
 * in consecutive rows, cover the same quarters, and neither is squeezed into a lane.
 */
export function mergesRows(above: Segment | undefined, below: Segment | undefined): boolean {
  return !!above && !!below && above.laneCount === 1 && below.laneCount === 1
    && above.rowIndex + 1 === below.rowIndex
    && above.leftPct === below.leftPct && above.widthPct === below.widthPct;
}

/**
 * Where to centre a block's single label. A block that wraps past an hour boundary is
 * L-shaped — 11:45–12:30 is the last quarter of one row plus the first half of the
 * next — so centring over the bounding box of its segments would drop the text in the
 * empty corner between them. Centre it in the block's largest solid rectangle instead:
 * consecutive full-height rows covering the same quarters merge into one, the rest
 * stand alone. Returns null when the block has no segments on the sheet.
 */
export interface LabelRect extends Rect {
  isPrimary: boolean;
}

export function labelBoxes(segments: Segment[], rowH: number): LabelRect[] {
  // Collapse horizontally split pieces within the same row to their largest piece
  // so stepped partial-overlap blocks get one label in that row, not duplicate labels.
  const byRow = new Map<number, Segment[]>();
  for (const s of segments) {
    const arr = byRow.get(s.rowIndex);
    if (arr) arr.push(s);
    else byRow.set(s.rowIndex, [s]);
  }
  const perRowBest: Segment[] = [];
  for (const rowSegs of [...byRow.entries()].sort((a, z) => a[0] - z[0]).map(([, v]) => v)) {
    const sorted = [...rowSegs].sort((a, z) => a.leftPct - z.leftPct);
    let best = sorted[0];
    let bestArea = best.widthPct * (rowH / best.laneCount);
    for (let i = 1; i < sorted.length; i++) {
      const area = sorted[i].widthPct * (rowH / sorted[i].laneCount);
      if (area > bestArea) {
        best = sorted[i];
        bestArea = area;
      }
    }
    perRowBest.push(best);
  }

  const rects: Rect[] = [];
  perRowBest.forEach((s, i) => {
    const h = rowH / s.laneCount;
    const top = s.rowIndex * rowH + s.lane * h;
    const last = rects[rects.length - 1];
    if (mergesRows(perRowBest[i - 1], s)) last.height = top + h - last.top;
    else rects.push({ top, height: h, left: s.leftPct, width: s.widthPct });
  });
  if (rects.length === 0) return [];
  // Ties go to the earliest rectangle, so the primary label reads where the block starts.
  let bestIdx = 0;
  for (let i = 1; i < rects.length; i++) {
    if (rects[i].width * rects[i].height > rects[bestIdx].width * rects[bestIdx].height) {
      bestIdx = i;
    }
  }
  return rects.map((r, i) => ({ ...r, isPrimary: i === bestIdx }));
}

export function labelBox(segments: Segment[], rowH: number): Rect | null {
  const boxes = labelBoxes(segments, rowH);
  const primary = boxes.find((b) => b.isPrimary);
  if (!primary) return null;
  const { top, height, left, width } = primary;
  return { top, height, left, width };
}

/**
 * Map a pointer position over the grid's cells area to a half-quarter (7.5-minute)
 * snapped absolute minute: the row gives the hour, the x-fraction the slot within it.
 */
export function minutesFromPoint(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number },
  startHour: number,
  endHour: number,
  rowH: number,
): number {
  const rows = endHour - startHour + 1;
  const rowIndex = clamp(Math.floor((y - rect.top) / rowH), 0, rows - 1);
  const hour = startHour + rowIndex;
  const frac = clamp((x - rect.left) / rect.width, 0, 0.999999);
  const minuteInHour = Math.floor((frac * 60) / SNAP) * SNAP;
  return hour * 60 + minuteInHour;
}
