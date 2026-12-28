import { describe, it, expect } from 'vitest';
import { CATEGORY, TASK_PALETTE } from '../../shared/defaults.ts';
import { assignColors, readableInk } from './colors';
import { createBlock, type Block } from './model';

const palette = ['#e11', '#1e1', '#11e', '#ee1'];

function mk(part: Partial<Block>): Block {
  return createBlock({
    label: 't', startMin: 0, endMin: 30,
    color: '#000', source: 'manual', ...part,
  });
}

describe('assignColors', () => {
  it('gives touching task blocks different colors', () => {
    const a = mk({ startMin: 420, endMin: 480 });
    const b = mk({ startMin: 450, endMin: 510 });
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  it('does not recolor skeleton or calendar blocks and respects skeleton as constraint', () => {
    const sk = mk({ source: 'skeleton', color: '#e11', startMin: 420, endMin: 480 });
    const cal = mk({ source: 'calendar', color: '#2563eb', startMin: 420, endMin: 480 });
    const task = mk({ startMin: 480, endMin: 540 });
    const map = assignColors([sk, cal, task], palette);
    expect(map[sk.id]).toBe('#e11');
    expect(map[cal.id]).toBe('#2563eb');
    expect(map[task.id]).not.toBe('#e11');
  });

  it('colors every block from the palette', () => {
    const a = mk({ startMin: 360, endMin: 390 });
    const b = mk({ startMin: 1200, endMin: 1230 });
    const map = assignColors([a, b], palette);
    expect(palette).toContain(map[a.id]);
    expect(palette).toContain(map[b.id]);
  });

  it('is deterministic for a given block id', () => {
    const a = mk({ id: 'fixed-id', startMin: 360, endMin: 390 });
    expect(assignColors([a], palette)[a.id]).toBe(assignColors([a], palette)[a.id]);
  });

  it('gives vertically-stacked full-hour blocks different colors', () => {
    const a = mk({ startMin: 15 * 60, endMin: 16 * 60 });
    const b = mk({ startMin: 16 * 60, endMin: 17 * 60 });
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  it('gives column-aligned blocks in adjacent rows different colors even with a time gap', () => {
    const a = mk({ startMin: 15 * 60, endMin: 15 * 60 + 45 });
    const b = mk({ startMin: 16 * 60, endMin: 16 * 60 + 36 });
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  it('gives diagonally-adjacent blocks different colors', () => {
    const a = mk({ startMin: 16 * 60 + 45, endMin: 17 * 60 });
    const b = mk({ startMin: 17 * 60, endMin: 17 * 60 + 45 });
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });
});

describe('Swiss Studio palette & readableInk', () => {
  it('keeps routine category colors completely disjoint from task palette accents', () => {
    const routineSet = new Set(Object.values(CATEGORY).map((c) => c.toLowerCase()));
    for (const hex of TASK_PALETTE) {
      expect(routineSet.has(hex.toLowerCase())).toBe(false);
    }
  });

  it('chooses readable dark or white ink across all routine and vibrant task tones', () => {
    expect(readableInk(CATEGORY.sleep)).toBe('#111111');
    expect(readableInk(CATEGORY.meal)).toBe('#111111');
    expect(readableInk(CATEGORY.routineRed)).toBe('#ffffff');
    expect(readableInk(CATEGORY.routineGreen)).toBe('#ffffff');
    expect(readableInk(CATEGORY.routineBlue)).toBe('#ffffff');
    for (const hex of TASK_PALETTE) {
      expect(['#111111', '#ffffff']).toContain(readableInk(hex));
    }
  });
});
