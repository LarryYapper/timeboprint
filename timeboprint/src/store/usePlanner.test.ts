import { describe, it, expect, beforeEach } from 'vitest';
import { usePlanner } from './usePlanner';
import { loadDay } from '../persistence/storage';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('usePlanner', () => {
  it('opens a date, cloning the skeleton', () => {
    expect(usePlanner.getState().doc?.blocks.length).toBeGreaterThan(0);
  });

  it('addManualBlock adds and autosaves', () => {
    usePlanner.getState().addManualBlock({ startMin: 540, colStart: 0 });
    const doc = usePlanner.getState().doc!;
    expect(doc.blocks.some((b) => b.source === 'manual')).toBe(true);
    expect(loadDay('2026-06-03')?.blocks.length).toBe(doc.blocks.length); // persisted
  });

  it('does not auto-select the new block (no delete cross on create)', () => {
    usePlanner.getState().addManualBlock({ startMin: 540, colStart: 0 });
    expect(usePlanner.getState().selectedId).toBeNull();
  });

  it('recomputes colors after add', () => {
    usePlanner.getState().addManualBlock({ startMin: 540, colStart: 0 });
    const id = usePlanner.getState().doc!.blocks.find((b) => b.source === 'manual')!.id;
    expect(usePlanner.getState().colorMap[id]).toBeTruthy();
  });
});
