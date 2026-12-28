import { describe, it, expect } from 'vitest';
import {
  createBlock, addBlock, updateBlock, deleteBlock, moveBlock, resizeBlock,
  newDay, type DayDoc,
} from './model';
import { DEFAULT_SETTINGS } from '../constants';

const settings = {
  ...DEFAULT_SETTINGS,
  skeleton: [createBlock({ label: 'Spánek', startMin: 6 * 60, endMin: 7 * 60, color: '#ffe08a', source: 'skeleton' })],
};

describe('newDay', () => {
  it('clones the skeleton into a fresh dated doc', () => {
    const d = newDay('2026-06-03', settings);
    expect(d.date).toBe('2026-06-03');
    expect(d.startHour).toBe(6);
    expect(d.endHour).toBe(23);
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0].source).toBe('skeleton');
    expect(d.blocks[0].id).not.toBe(settings.skeleton[0].id);
    expect(d.hiddenTodoistIds).toEqual([]);
    expect(d.hiddenCalendarEventIds).toEqual([]);
  });
});

describe('block ops', () => {
  const base = (): DayDoc => newDay('2026-06-03', { ...settings, skeleton: [] });

  it('addBlock appends', () => {
    const b = createBlock({ label: 'Task', startMin: 540, endMin: 570, color: '#f00', source: 'manual' });
    const d = addBlock(base(), b);
    expect(d.blocks).toHaveLength(1);
  });

  it('moveBlock snaps and preserves duration within bounds', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = moveBlock(d, b.id, { startMin: 613 }, { minStart: 360, maxEnd: 1440 });
    const m = d.blocks[0];
    expect(m.startMin).toBe(615);
    expect(m.endMin).toBe(675);
  });

  it('moveBlock clamps startMin so block does not overflow day end', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = moveBlock(d, b.id, { startMin: 1425 }, { minStart: 360, maxEnd: 1440 });
    expect(d.blocks[0].startMin).toBe(1380);
    expect(d.blocks[0].endMin).toBe(1440);
  });

  it('resizeBlock enforces the 7.5-min half-quarter minimum', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = resizeBlock(d, b.id, { endMin: 541 });
    expect(d.blocks[0].endMin).toBe(547.5);
    d = resizeBlock(d, b.id, { endMin: 548 });
    expect(d.blocks[0].endMin).toBe(547.5);
  });

  it('updateBlock patches label/color', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = updateBlock(d, b.id, { label: 'New', color: '#0f0' });
    expect(d.blocks[0].label).toBe('New');
    expect(d.blocks[0].color).toBe('#0f0');
  });

  it('deleteBlock removes by id', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = deleteBlock(d, b.id);
    expect(d.blocks).toHaveLength(0);
  });
});
