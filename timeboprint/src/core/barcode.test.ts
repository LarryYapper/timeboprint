import { describe, it, expect } from 'vitest';
import {
  code128ModuleCount, requiredWidthMm, fitsInline, partition,
} from './barcode';
import { createBlock, type Block } from './model';

const ID16 = '6X7rfFVPjhvv84XG'; // 16 chars, like a Todoist task id

function task(part: Partial<Block>): Block {
  return createBlock({
    label: 't', startMin: 9 * 60, endMin: 10 * 60, colStart: 0, colSpan: 2,
    color: '#000', source: 'todoist', sourceId: ID16, ...part,
  });
}

describe('code128ModuleCount', () => {
  it('uses the set-B upper bound 11n + 35 (excludes quiet zones)', () => {
    expect(code128ModuleCount('A')).toBe(11 * 1 + 35);
    expect(code128ModuleCount(ID16)).toBe(11 * 16 + 35); // 211
  });
});

describe('requiredWidthMm', () => {
  it('a 16-char id needs roughly 55-58mm at X=0.25mm', () => {
    const w = requiredWidthMm(ID16);
    expect(w).toBeGreaterThanOrEqual(55);
    expect(w).toBeLessThanOrEqual(58);
  });
  it('grows with id length', () => {
    expect(requiredWidthMm('AAAAAAAAAAAAAAAAAAAA')).toBeGreaterThan(requiredWidthMm('AAA'));
  });
});

describe('fitsInline', () => {
  it('true for a wide (2-col) and long (60min) block', () => {
    expect(fitsInline(ID16, { colSpan: 2, durationMin: 60 })).toBe(true);
  });
  it('false for a 1-column block (too narrow)', () => {
    expect(fitsInline(ID16, { colSpan: 1, durationMin: 60 })).toBe(false);
  });
  it('false for a very short block (too little height)', () => {
    expect(fitsInline(ID16, { colSpan: 2, durationMin: 30 })).toBe(false);
  });
});

describe('partition', () => {
  it('splits todoist+sourceId blocks into inline vs numbered legend', () => {
    const big = task({ colSpan: 2, startMin: 9 * 60, endMin: 10 * 60 });          // fits
    const small = task({ colSpan: 1, startMin: 11 * 60, endMin: 11 * 60 + 30 });  // legend
    const manual = task({ source: 'manual', colSpan: 1, startMin: 8 * 60, endMin: 8 * 60 + 30 });
    const noId = task({ sourceId: undefined, colSpan: 1, startMin: 7 * 60, endMin: 7 * 60 + 30 });
    const { inline, legend } = partition([small, big, manual, noId]);
    expect(inline.has(big.id)).toBe(true);
    expect(inline.has(small.id)).toBe(false);
    expect(legend).toEqual([{ id: small.id, n: 1 }]);
  });

  it('numbers legend entries by start time', () => {
    const later = task({ colSpan: 1, startMin: 14 * 60, endMin: 14 * 60 + 30 });
    const earlier = task({ colSpan: 1, startMin: 8 * 60, endMin: 8 * 60 + 30 });
    const { legend } = partition([later, earlier]);
    expect(legend).toEqual([{ id: earlier.id, n: 1 }, { id: later.id, n: 2 }]);
  });
});
