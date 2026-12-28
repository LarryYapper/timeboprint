import { describe, it, expect } from 'vitest';
import { labelBox, labelBoxes, layoutDay, minutesFromPoint, type Segment } from './layout';
import type { Block } from './model';

const block = (id: string, startMin: number, endMin: number): Block => ({
  id, label: id, startMin, endMin, color: '#000', source: 'manual',
});

const seg = (segs: Segment[], blockId: string) => segs.filter((s) => s.blockId === blockId);

describe('layoutDay', () => {
  it('maps a full-hour block to one full-width segment', () => {
    const out = seg(layoutDay([block('a', 6 * 60, 7 * 60)], 6, 23), 'a');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ rowIndex: 0, leftPct: 0, widthPct: 100, lane: 0, laneCount: 1, isFirst: true, isLast: true });
  });

  it('splits a 1.5-hour block into a full row and a half row', () => {
    const out = seg(layoutDay([block('a', 7 * 60, 8 * 60 + 30)], 6, 23), 'a');
    expect(out).toHaveLength(2);
    const [r1, r2] = out.sort((x, y) => x.rowIndex - y.rowIndex);
    expect(r1).toMatchObject({ rowIndex: 1, leftPct: 0, widthPct: 100, isFirst: true, isLast: false });
    expect(r2).toMatchObject({ rowIndex: 2, leftPct: 0, widthPct: 50, isFirst: false, isLast: true });
  });

  it('places a sub-hour block in the right quarters', () => {
    const out = seg(layoutDay([block('a', 7 * 60 + 15, 7 * 60 + 45)], 6, 23), 'a');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ rowIndex: 1, leftPct: 25, widthPct: 50 });
  });

  it('stacks two time-overlapping blocks into two lanes', () => {
    const out = layoutDay([block('a', 7 * 60, 8 * 60), block('b', 7 * 60, 8 * 60)], 6, 23);
    const a = seg(out, 'a')[0];
    const b = seg(out, 'b')[0];
    expect(a.laneCount).toBe(2);
    expect(b.laneCount).toBe(2);
    expect(new Set([a.lane, b.lane])).toEqual(new Set([0, 1]));
  });

  it('keeps sequential same-row blocks at full height (one lane)', () => {
    const out = layoutDay([block('a', 7 * 60, 7 * 60 + 30), block('b', 7 * 60 + 30, 8 * 60)], 6, 23);
    expect(seg(out, 'a')[0]).toMatchObject({ lane: 0, laneCount: 1, leftPct: 0, widthPct: 50 });
    expect(seg(out, 'b')[0]).toMatchObject({ lane: 0, laneCount: 1, leftPct: 50, widthPct: 50 });
  });

  it('drops segments outside the hour range', () => {
    const out = seg(layoutDay([block('a', 5 * 60, 6 * 60 + 30)], 6, 23), 'a');
    expect(out).toHaveLength(1); // only the 6:00–6:30 part survives
    expect(out[0]).toMatchObject({ rowIndex: 0, leftPct: 0, widthPct: 50 });
  });

  it('fills full row height for non-overlapping portion and splits vertically only where blocks overlap', () => {
    // Ranní rutina 07:00–08:00 + task 07:45–08:00
    const out = layoutDay([
      block('routine', 7 * 60, 8 * 60),
      block('task', 7 * 60 + 45, 8 * 60),
    ], 6, 23);

    const routineSegs = seg(out, 'routine').sort((a, z) => a.leftPct - z.leftPct);
    expect(routineSegs).toHaveLength(2);
    expect(routineSegs[0]).toMatchObject({
      rowIndex: 1, leftPct: 0, widthPct: 75, lane: 0, laneCount: 1, isFirst: true, isLast: false,
    });
    expect(routineSegs[1]).toMatchObject({
      rowIndex: 1, leftPct: 75, widthPct: 25, lane: 0, laneCount: 2, isFirst: false, isLast: true,
    });

    const taskSegs = seg(out, 'task');
    expect(taskSegs).toHaveLength(1);
    expect(taskSegs[0]).toMatchObject({
      rowIndex: 1, leftPct: 75, widthPct: 25, lane: 1, laneCount: 2, isFirst: true, isLast: true,
    });

    // Stepped same-row pieces collapse to a single primary label in the full-height region
    expect(labelBoxes(routineSegs, 40)).toEqual([
      { top: 40, height: 40, left: 0, width: 75, isPrimary: true },
    ]);
  });
});

describe('labelBox', () => {
  const boxOf = (b: Block, rowH = 40) => labelBox(seg(layoutDay([b], 6, 23), b.id), rowH);

  it('covers the single segment of a within-the-hour block', () => {
    expect(boxOf(block('a', 7 * 60 + 15, 7 * 60 + 45)))
      .toEqual({ top: 40, height: 40, left: 25, width: 50 });
  });

  it('spans both rows when a block covers the same quarters in each', () => {
    expect(boxOf(block('a', 7 * 60, 9 * 60)))
      .toEqual({ top: 40, height: 80, left: 0, width: 100 });
  });

  it('stays inside the colour when the block wraps past the hour (L-shaped)', () => {
    // 11:45–12:30 = last quarter of row 5 + first half of row 6. The bounding box of
    // those two segments is the whole width of both rows, most of which is empty.
    const box = boxOf(block('a', 11 * 60 + 45, 12 * 60 + 30));
    expect(box).toEqual({ top: 240, height: 40, left: 0, width: 50 }); // the bigger half
  });

  it('picks the earliest of two equally sized wrapped halves', () => {
    // 12:30–13:30 = second half of row 6 + first half of row 7.
    expect(boxOf(block('a', 12 * 60 + 30, 13 * 60 + 30)))
      .toEqual({ top: 240, height: 40, left: 50, width: 50 });
  });

  it('prefers a whole row over the part-row it wraps from', () => {
    // 9:30–11:00 = second half of row 3 + the whole of row 4. Centring over both would
    // put the label on the boundary, half of it in the empty part of row 3.
    expect(boxOf(block('a', 9 * 60 + 30, 11 * 60)))
      .toEqual({ top: 160, height: 40, left: 0, width: 100 });
  });

  it('never merges rows across stacked lanes', () => {
    const out = layoutDay([block('a', 7 * 60, 9 * 60), block('b', 7 * 60, 9 * 60)], 6, 23);
    const a = seg(out, 'a');
    const lane = a[0].lane;
    expect(labelBox(a, 40)).toEqual({ top: 40 + lane * 20, height: 20, left: 0, width: 100 });
  });

  it('returns null when the block has no visible segments', () => {
    expect(labelBox([], 40)).toBeNull();
  });

  it('returns all rectangles with primary marked for L-shaped wrapped blocks', () => {
    // 18:45–19:30 = last quarter of 18:xx + first half of 19:xx
    const boxes = labelBoxes(seg(layoutDay([block('a', 18 * 60 + 45, 19 * 60 + 30)], 6, 23), 'a'), 40);
    expect(boxes).toEqual([
      { top: 480, height: 40, left: 75, width: 25, isPrimary: false },
      { top: 520, height: 40, left: 0, width: 50, isPrimary: true },
    ]);
  });
});

describe('minutesFromPoint', () => {
  const rect = { left: 0, top: 0, width: 400 };

  it('maps top-left to the start hour, first quarter', () => {
    expect(minutesFromPoint(0, 0, rect, 6, 23, 40)).toBe(6 * 60);
  });

  it('maps mid-row to the right hour and quarter', () => {
    // y=40 → row 1 → hour 7; x=200 → 50% → :30
    expect(minutesFromPoint(200, 40, rect, 6, 23, 40)).toBe(7 * 60 + 30);
  });

  it('snaps within the hour to 7.5-minute half-quarters', () => {
    expect(minutesFromPoint(399, 0, rect, 6, 23, 40)).toBe(6 * 60 + 52.5);
    // x=60 → 15% of the hour = 9 min → first half of the first quarter's second half
    expect(minutesFromPoint(60, 0, rect, 6, 23, 40)).toBe(6 * 60 + 7.5);
  });

  it('clamps below the first row and above the last', () => {
    expect(minutesFromPoint(0, -50, rect, 6, 23, 40)).toBe(6 * 60);
    expect(minutesFromPoint(0, 100000, rect, 6, 23, 40)).toBe(23 * 60);
  });
});
