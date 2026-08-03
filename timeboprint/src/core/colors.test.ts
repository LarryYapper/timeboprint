import { describe, it, expect } from 'vitest';
import { assignColors } from './colors';
import { createBlock, type Block } from './model';

const palette = ['#e11', '#1e1', '#11e', '#ee1'];

function mk(part: Partial<Block>): Block {
  return createBlock({
    label: 't', startMin: 0, endMin: 30, colStart: 0, colSpan: 1,
    color: '#000', source: 'manual', ...part,
  });
}

describe('assignColors', () => {
  it('gives touching task blocks different colors', () => {
    const a = mk({ startMin: 420, endMin: 480, colStart: 0, colSpan: 2 });
    const b = mk({ startMin: 450, endMin: 510, colStart: 1, colSpan: 2 }); // overlaps a
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  it('does not recolor skeleton blocks but respects them as constraints', () => {
    const sk = mk({ source: 'skeleton', color: '#e11', startMin: 420, endMin: 480, colStart: 0, colSpan: 2 });
    const task = mk({ startMin: 420, endMin: 480, colStart: 2, colSpan: 1 }); // adjacent to skeleton
    const map = assignColors([sk, task], palette);
    expect(map[sk.id]).toBe('#e11');          // unchanged
    expect(map[task.id]).not.toBe('#e11');    // avoids the neighbor's color
  });

  it('colors every block from the palette (reuse allowed for non-touching)', () => {
    const a = mk({ startMin: 360, endMin: 390, colStart: 0, colSpan: 1 });
    const b = mk({ startMin: 1200, endMin: 1230, colStart: 0, colSpan: 1 });
    const map = assignColors([a, b], palette);
    // Pick is seeded by block id (varied, not always palette[0]); the only
    // invariant for non-touching blocks is that each gets a valid palette colour.
    expect(palette).toContain(map[a.id]);
    expect(palette).toContain(map[b.id]);
  });

  it('is deterministic for a given block id', () => {
    const a = mk({ id: 'fixed-id', startMin: 360, endMin: 390 });
    expect(assignColors([a], palette)[a.id]).toBe(assignColors([a], palette)[a.id]);
  });

  // The quarter grid wraps time into hour rows, so two blocks stacked in adjacent
  // rows are visually touching and must differ.
  it('gives vertically-stacked full-hour blocks different colors', () => {
    const a = mk({ startMin: 15 * 60, endMin: 16 * 60 }); // fills row 15
    const b = mk({ startMin: 16 * 60, endMin: 17 * 60 }); // fills row 16, directly below
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  // Regression: the old linear-time test missed this. A ends at 15:45 and B starts
  // at 16:00 — not contiguous in time, but A's bottom-left cells sit directly above
  // B's top-left cells, so they touch across the row boundary and must differ.
  it('gives column-aligned blocks in adjacent rows different colors even with a time gap', () => {
    const a = mk({ startMin: 15 * 60, endMin: 15 * 60 + 45 });     // row 15, quarters 0..2
    const b = mk({ startMin: 16 * 60, endMin: 16 * 60 + 36 });     // row 16, quarters 0..2
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });

  // Diagonally-touching blocks (corner contact only) must also differ.
  it('gives diagonally-adjacent blocks different colors', () => {
    const a = mk({ startMin: 16 * 60 + 45, endMin: 17 * 60 });     // row 16, quarter 3 (bottom-right)
    const b = mk({ startMin: 17 * 60, endMin: 17 * 60 + 45 });     // row 17, quarters 0..2 (top-left)
    const map = assignColors([a, b], palette);
    expect(map[a.id]).not.toBe(map[b.id]);
  });
});
