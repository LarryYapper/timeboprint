import { describe, it, expect } from 'vitest';
import { snapMinutes, clamp, rangesOverlap, rangesAdjacent } from './time';

describe('snapMinutes', () => {
  it('snaps to the nearest 7.5-min half-quarter', () => {
    expect(snapMinutes(363)).toBe(360);
    expect(snapMinutes(367)).toBe(367.5);
    expect(snapMinutes(373)).toBe(375);
    expect(snapMinutes(360)).toBe(360);
    // Whole-minute round trip through Todoist: 7.5 → 8 → 7.5
    expect(snapMinutes(8)).toBe(7.5);
    expect(snapMinutes(23)).toBe(22.5);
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
