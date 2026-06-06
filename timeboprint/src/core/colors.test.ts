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

  it('non-touching blocks may share a color (palette reuse)', () => {
    const a = mk({ startMin: 360, endMin: 390, colStart: 0, colSpan: 1 });
    const b = mk({ startMin: 1200, endMin: 1230, colStart: 0, colSpan: 1 });
    const map = assignColors([a, b], palette);
    expect(map[a.id]).toBe(palette[0]);
    expect(map[b.id]).toBe(palette[0]);
  });
});
