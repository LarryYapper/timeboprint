import { describe, expect, it } from 'vitest';
import { buildPlanPayload, IGOR_LABEL_MAX, MAX_IGOR_BLOCKS } from './igor';
import type { Block, DayDoc } from '../core/model';

const TODAY = '2026-08-02';

function block(part: Partial<Block> & { label: string; startMin: number; endMin: number }): Block {
  return {
    id: part.label + part.startMin,
    colStart: 0,
    colSpan: 2,
    color: '#ccc',
    source: 'manual',
    ...part,
  };
}

function day(blocks: Block[], date = TODAY): DayDoc {
  return { date, startHour: 6, endHour: 23, title: 'Timeboxing', quote: '', blocks };
}

describe('buildPlanPayload', () => {
  it('returns null when there is no open day', () => {
    expect(buildPlanPayload(null, TODAY)).toBeNull();
  });

  it('returns null for a day that is not today', () => {
    const doc = day([block({ label: 'Write report', startMin: 540, endMin: 600 })], '2026-08-03');
    expect(buildPlanPayload(doc, TODAY)).toBeNull();
  });

  it('drops skeleton blocks and keeps planned work', () => {
    const doc = day([
      block({ label: 'Spánek', startMin: 360, endMin: 420, source: 'skeleton' }),
      block({ label: 'Oběd', startMin: 720, endMin: 780, source: 'skeleton' }),
      block({ label: 'Write report', startMin: 540, endMin: 600 }),
      block({ label: 'Call Bob', startMin: 660, endMin: 690, source: 'todoist' }),
    ]);
    const plan = buildPlanPayload(doc, TODAY);
    expect(plan?.blocks.map((b) => b.l)).toEqual(['Write report', 'Call Bob']);
  });

  it('carries the date so the device can reject a stale plan', () => {
    expect(buildPlanPayload(day([]), TODAY)?.date).toBe(TODAY);
  });

  it('sorts by start time, then by column', () => {
    const doc = day([
      block({ label: 'Late', startMin: 900, endMin: 960 }),
      block({ label: 'Right', startMin: 540, endMin: 600, colStart: 2 }),
      block({ label: 'Left', startMin: 540, endMin: 600, colStart: 0 }),
    ]);
    expect(buildPlanPayload(doc, TODAY)?.blocks.map((b) => b.l)).toEqual(['Left', 'Right', 'Late']);
  });

  it('maps to the compact wire shape', () => {
    const doc = day([block({ label: 'Write report', startMin: 540, endMin: 600 })]);
    expect(buildPlanPayload(doc, TODAY)?.blocks[0]).toEqual({ s: 540, e: 600, l: 'Write report' });
  });

  it('truncates long labels', () => {
    const long = 'A really quite excessively long block label';
    const plan = buildPlanPayload(day([block({ label: long, startMin: 540, endMin: 600 })]), TODAY);
    expect(plan?.blocks[0].l).toBe(long.slice(0, IGOR_LABEL_MAX));
    expect(plan?.blocks[0].l.length).toBe(IGOR_LABEL_MAX);
  });

  it('caps the number of blocks to what the device can hold', () => {
    const many = Array.from({ length: MAX_IGOR_BLOCKS + 6 }, (_, i) =>
      block({ label: `B${i}`, startMin: 360 + i * 15, endMin: 375 + i * 15 }));
    expect(buildPlanPayload(day(many), TODAY)?.blocks).toHaveLength(MAX_IGOR_BLOCKS);
  });

  it('keeps the earliest blocks when capping', () => {
    const many = Array.from({ length: MAX_IGOR_BLOCKS + 2 }, (_, i) =>
      block({ label: `B${i}`, startMin: 360 + i * 15, endMin: 375 + i * 15 }));
    const plan = buildPlanPayload(day(many.reverse()), TODAY);
    expect(plan?.blocks[0].l).toBe('B0');
    expect(plan?.blocks.at(-1)?.l).toBe(`B${MAX_IGOR_BLOCKS - 1}`);
  });

  it('skips zero-length blocks the device would reject anyway', () => {
    const doc = day([
      block({ label: 'Real', startMin: 540, endMin: 600 }),
      block({ label: 'Empty', startMin: 600, endMin: 600 }),
    ]);
    expect(buildPlanPayload(doc, TODAY)?.blocks.map((b) => b.l)).toEqual(['Real']);
  });

  it('does not mutate the document it reads', () => {
    const blocks = [
      block({ label: 'Late', startMin: 900, endMin: 960 }),
      block({ label: 'Early', startMin: 540, endMin: 600 }),
    ];
    const doc = day(blocks);
    buildPlanPayload(doc, TODAY);
    expect(doc.blocks.map((b) => b.label)).toEqual(['Late', 'Early']);
  });
});
