import { describe, it, expect } from 'vitest';
import {
  createBlock, addBlock, updateBlock, deleteBlock, moveBlock, resizeBlock,
  newDay, type DayDoc, type Settings,
} from './model';
import { DEFAULT_SETTINGS } from '../constants';

const settings: Settings = {
  skeleton: [createBlock({ label: 'Spánek', startMin: 6 * 60, endMin: 7 * 60, colStart: 0, colSpan: 4, color: '#ffe08a', source: 'skeleton' })],
  categories: [], taskPalette: ['#f00', '#0f0'], deselectedCalendars: [],
};

describe('newDay', () => {
  it('clones the skeleton into a fresh dated doc', () => {
    const d = newDay('2026-06-03', settings);
    expect(d.date).toBe('2026-06-03');
    expect(d.startHour).toBe(6);
    expect(d.endHour).toBe(23);
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0].source).toBe('skeleton');
    // cloned, not shared
    expect(d.blocks[0].id).not.toBe(settings.skeleton[0].id);
  });
});

describe('block ops', () => {
  const base = (): DayDoc => newDay('2026-06-03', { ...settings, skeleton: [] });

  it('addBlock appends', () => {
    const b = createBlock({ label: 'Task', startMin: 540, endMin: 570, colStart: 0, colSpan: 2, color: '#f00', source: 'manual' });
    const d = addBlock(base(), b);
    expect(d.blocks).toHaveLength(1);
  });

  it('moveBlock snaps and keeps duration', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = moveBlock(d, b.id, { startMin: 613, colStart: 2 }); // 10:13 -> 10:15
    const m = d.blocks[0];
    expect(m.startMin).toBe(615);
    expect(m.endMin).toBe(675); // duration 60 preserved
    expect(m.colStart).toBe(2);
  });

  it('moveBlock clamps columns so colStart+colSpan<=4', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 570, colStart: 0, colSpan: 3, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = moveBlock(d, b.id, { startMin: 540, colStart: 3 }); // would overflow
    expect(d.blocks[0].colStart).toBe(1); // clamped to fit span 3
  });

  it('resizeBlock enforces 15-min minimum', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = resizeBlock(d, b.id, { endMin: 545 }); // snaps to 540, but min 15 -> 555
    expect(d.blocks[0].endMin).toBe(555);
  });

  it('updateBlock patches label/color', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = updateBlock(d, b.id, { label: 'New', color: '#0f0' });
    expect(d.blocks[0].label).toBe('New');
    expect(d.blocks[0].color).toBe('#0f0');
  });

  it('deleteBlock removes by id', () => {
    const b = createBlock({ label: 'T', startMin: 540, endMin: 600, colStart: 0, colSpan: 1, color: '#f00', source: 'manual' });
    let d = addBlock(base(), b);
    d = deleteBlock(d, b.id);
    expect(d.blocks).toHaveLength(0);
  });
});

describe('newDay todoist fields', () => {
  it('initializes an empty tray and no import timestamp', () => {
    const doc = newDay('2026-06-07', DEFAULT_SETTINGS);
    expect(doc.unscheduled).toEqual([]);
    expect(doc.todoistImportedAt).toBeUndefined();
  });
});
