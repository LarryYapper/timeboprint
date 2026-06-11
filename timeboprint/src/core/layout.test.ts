import { describe, it, expect } from 'vitest';
import { layoutDay, minutesFromPoint, type Segment } from './layout';
import type { Block } from './model';

const block = (id: string, startMin: number, endMin: number): Block => ({
  id, label: id, startMin, endMin, colStart: 0, colSpan: 4, color: '#000', source: 'manual',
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

  it('snaps within the hour to 15-minute quarters', () => {
    expect(minutesFromPoint(399, 0, rect, 6, 23, 40)).toBe(6 * 60 + 45);
  });

  it('clamps below the first row and above the last', () => {
    expect(minutesFromPoint(0, -50, rect, 6, 23, 40)).toBe(6 * 60);
    expect(minutesFromPoint(0, 100000, rect, 6, 23, 40)).toBe(23 * 60);
  });
});
