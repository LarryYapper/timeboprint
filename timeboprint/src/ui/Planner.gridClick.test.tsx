import { describe, it, expect, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { createBlock } from '../core/model';
import { DEFAULT_SETTINGS } from '../constants';

const HOURS = 18;
const ROW_H = 40;
const RECT = { left: 100, top: 0, right: 500, bottom: HOURS * ROW_H, width: 400, height: HOURS * ROW_H, x: 100, y: 0, toJSON() {} };

beforeEach(() => {
  resetStoreTimersForTest();
  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [
        createBlock({ label: 'Spánek', startMin: 360, endMin: 420, color: '#f5c443', source: 'skeleton' }),
      ],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: DEFAULT_SETTINGS,
    selectedId: null,
    creator: null,
  });
});

function renderPlanner() {
  const { container } = render(<Planner />);
  const grid = container.querySelector('.grid') as HTMLElement;
  const blocks = container.querySelector('.blocks') as HTMLElement;
  blocks.getBoundingClientRect = () => ({ ...RECT }) as DOMRect;
  return { container, grid };
}

describe('drag-to-paint on the grid opens Quick Add', () => {
  it('opens Quick Add for a single cell click (15m slot)', () => {
    const { grid } = renderPlanner();

    fireEvent.pointerDown(grid, { button: 0, clientX: 300, clientY: ROW_H * 0.5 }); // 06:30
    fireEvent.pointerUp(window);
    expect(usePlanner.getState().creator).toMatchObject({
      startMin: 6 * 60 + 30,
      durationMin: 15,
    });
  });

  it('paints a multi-quarter range when dragging across cells', () => {
    const { grid } = renderPlanner();

    fireEvent.pointerDown(grid, { button: 0, clientX: 100, clientY: ROW_H * 4 + 10 }); // 10:00
    fireEvent.pointerMove(window, { clientX: 450, clientY: ROW_H * 4 + 10 });           // 10:45
    fireEvent.pointerUp(window);

    expect(usePlanner.getState().creator).toMatchObject({
      startMin: 10 * 60,
      durationMin: 60,
    });
  });

  it('does not open Quick Add when clicking an existing block', () => {
    const { container } = renderPlanner();
    const block = container.querySelector('.block') as HTMLElement;
    fireEvent.pointerDown(block, { button: 0 });
    fireEvent.pointerUp(window);
    expect(usePlanner.getState().creator).toBeNull();
  });

  it('first pointerdown on empty space clears a selection instead of opening Quick Add', () => {
    const doc = usePlanner.getState().doc!;
    const b = createBlock({ label: 'Sel', startMin: 600, endMin: 615, color: '#ccc', source: 'manual' });
    usePlanner.setState({ doc: { ...doc, blocks: [...doc.blocks, b] }, selectedId: b.id });
    const { grid } = renderPlanner();

    fireEvent.pointerDown(grid, { button: 0, clientX: 100, clientY: ROW_H * 0.5 });
    fireEvent.pointerUp(window);
    expect(usePlanner.getState().selectedId).toBeNull();
    expect(usePlanner.getState().creator).toBeNull();

    fireEvent.pointerDown(grid, { button: 0, clientX: 100, clientY: ROW_H * 0.5 });
    fireEvent.pointerUp(window);
    expect(usePlanner.getState().creator?.startMin).toBe(6 * 60);
  });
});
