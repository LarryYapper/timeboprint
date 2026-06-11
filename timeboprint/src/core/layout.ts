import type { Block } from './model';
import { clamp } from './time';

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
    // Greedy lane assignment over quarter-intervals (sorted by start).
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
    const laneCount = laneEnds.length;
    for (const r of sorted) {
      out.push({
        blockId: r.blockId,
        rowIndex: r.rowIndex,
        leftPct: (r.qStart / QUARTERS) * 100,
        widthPct: ((r.qEnd - r.qStart) / QUARTERS) * 100,
        lane: laneOf.get(r)!,
        laneCount,
        isFirst: r.isFirst,
        isLast: r.isLast,
      });
    }
  }
  return out;
}

/**
 * Map a pointer position over the grid's cells area to a 15-minute-snapped absolute
 * minute: the row gives the hour, the x-fraction gives the quarter within that hour.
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
  const minuteInHour = Math.floor((frac * 60) / 15) * 15;
  return hour * 60 + minuteInHour;
}
