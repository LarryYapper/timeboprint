import { describe, it, expect } from 'vitest';
import { snapMinutes, clamp, rangesOverlap, rangesAdjacent, rectsTouch } from './time';

describe('snapMinutes', () => {
  it('snaps to nearest 15', () => {
    expect(snapMinutes(367)).toBe(360);   // 6:07 -> 6:00
    expect(snapMinutes(373)).toBe(375);   // 6:13 -> 6:15
    expect(snapMinutes(360)).toBe(360);
  });
});

describe('clamp', () => {
  it('bounds a value', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});

describe('rangesOverlap', () => {
  it('true when intervals share interior', () => {
    expect(rangesOverlap(0, 30, 15, 45)).toBe(true);
  });
  it('false when only touching at an endpoint', () => {
    expect(rangesOverlap(0, 30, 30, 60)).toBe(false);
  });
});

describe('rangesAdjacent', () => {
  it('true when one ends exactly where the other begins', () => {
    expect(rangesAdjacent(0, 30, 30, 60)).toBe(true);
    expect(rangesAdjacent(30, 60, 0, 30)).toBe(true);
  });
  it('false when overlapping or separated', () => {
    expect(rangesAdjacent(0, 30, 15, 45)).toBe(false);
    expect(rangesAdjacent(0, 30, 45, 60)).toBe(false);
  });
});

describe('rectsTouch', () => {
  const a = { startMin: 420, endMin: 480, colStart: 0, colSpan: 3 }; // 7:00-8:00 cols 0..3
  it('overlapping rectangles touch', () => {
    const b = { startMin: 450, endMin: 510, colStart: 2, colSpan: 2 };
    expect(rectsTouch(a, b)).toBe(true);
  });
  it('vertically stacked, horizontally overlapping rectangles touch', () => {
    const b = { startMin: 480, endMin: 540, colStart: 0, colSpan: 2 }; // starts where a ends
    expect(rectsTouch(a, b)).toBe(true);
  });
  it('side-by-side, vertically overlapping rectangles touch', () => {
    const b = { startMin: 420, endMin: 480, colStart: 3, colSpan: 1 }; // col 3 begins where a ends (col 3)
    expect(rectsTouch(a, b)).toBe(true);
  });
  it('diagonally separated rectangles do not touch', () => {
    const b = { startMin: 540, endMin: 600, colStart: 3, colSpan: 1 };
    expect(rectsTouch(a, b)).toBe(false);
  });
});
