import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';
import { createBlock } from '../core/model';

const ID16 = '6X7rfFVPjhvv84XG';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
  // Add a fitting todoist block (2 cols, 60 min) and a too-small one (1 col, 30 min).
  const big = createBlock({ label: 'Write report', startMin: 9 * 60, endMin: 10 * 60, colStart: 0, colSpan: 2, color: '#abc', source: 'todoist', sourceId: ID16 });
  const small = createBlock({ label: 'Call Bob', startMin: 11 * 60, endMin: 11 * 60 + 30, colStart: 0, colSpan: 1, color: '#cba', source: 'todoist', sourceId: 'AB12cd34EF56gh78' });
  const doc = usePlanner.getState().doc!;
  usePlanner.setState({ doc: { ...doc, blocks: [...doc.blocks, big, small] } });
});

describe('Planner barcodes', () => {
  it('renders an inline barcode for a block that fits', () => {
    render(<Planner />);
    expect(document.querySelectorAll('.block__barcode svg.barcode').length).toBe(1);
  });

  it('puts a too-small task in the legend with a #n tag', () => {
    render(<Planner />);
    expect(screen.getAllByText('Call Bob').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('#1').length).toBeGreaterThanOrEqual(1); // on block and in legend
    expect(document.querySelectorAll('.legend svg.barcode').length).toBe(1);
  });

  it('renders no barcodes for non-todoist (skeleton) blocks', () => {
    render(<Planner />);
    // exactly two barcodes total: one inline + one legend
    expect(document.querySelectorAll('svg.barcode').length).toBe(2);
  });
});
