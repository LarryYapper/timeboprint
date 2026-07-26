import { describe, it, expect, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';
import { createBlock } from '../core/model';

// jsdom does no layout, so we stub the cells-layer rect and read the row height
// back from the grid's inline height (gridHeight = hours * rowH, hours = 18 for
// the default 6:00–23:00 sheet). Quarter mapping is driven purely by clientX, so
// it doesn't depend on rowH.
const HOURS = 18;
const RECT = { left: 100, top: 0, right: 500, bottom: 0, width: 400, height: 0, x: 100, y: 0, toJSON() {} };

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

function renderPlanner() {
  const { container } = render(<Planner />);
  const grid = container.querySelector('.grid') as HTMLElement;
  const blocks = container.querySelector('.blocks') as HTMLElement;
  const rowH = parseFloat(grid.style.height) / HOURS;
  blocks.getBoundingClientRect = () => ({ ...RECT }) as DOMRect;
  return { container, grid, rowH };
}

describe('clicking an empty grid cell opens the prefilled creator', () => {
  it('opens the creator prefilled with the clicked hour and quarter', () => {
    const { grid, rowH } = renderPlanner();

    fireEvent.click(grid, { clientX: 100, clientY: rowH * 0.5 });          // 06:00, left edge
    expect(usePlanner.getState().creatorPrefill).toBe('0600 ');

    fireEvent.click(grid, { clientX: 300, clientY: rowH * 0.5 });          // 06:30, half across
    expect(usePlanner.getState().creatorPrefill).toBe('0630 ');

    fireEvent.click(grid, { clientX: 100, clientY: rowH * 4 + rowH * 0.5 }); // 10:00, five rows down
    expect(usePlanner.getState().creatorPrefill).toBe('1000 ');
  });

  it('does not open the creator when the click lands on a block', () => {
    const { container } = renderPlanner();
    const block = container.querySelector('.block') as HTMLElement; // a skeleton block
    expect(block).not.toBeNull();
    fireEvent.click(block);
    expect(usePlanner.getState().creatorPrefill).toBeNull();
  });

  it('first click on empty space clears a selection instead of opening the creator', () => {
    // Seed a selected block so the click has a selection to clear.
    const doc = usePlanner.getState().doc!;
    const b = createBlock({ label: 'Sel', startMin: 600, endMin: 615, colStart: 0, colSpan: 2, color: '#ccc', source: 'manual' });
    usePlanner.setState({ doc: { ...doc, blocks: [...doc.blocks, b] }, selectedId: b.id });
    const { grid, rowH } = renderPlanner();

    fireEvent.click(grid, { clientX: 100, clientY: rowH * 0.5 });
    expect(usePlanner.getState().selectedId).toBeNull();       // deselected
    expect(usePlanner.getState().creatorPrefill).toBeNull();   // but creator not opened

    // A second click, now with nothing selected, opens the creator.
    fireEvent.click(grid, { clientX: 100, clientY: rowH * 0.5 });
    expect(usePlanner.getState().creatorPrefill).toBe('0600 ');
  });
});
