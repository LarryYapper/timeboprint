import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';
import { createBlock } from '../core/model';

const ID16 = '6X7rfFVPjhvv84XG';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
  // Two todoist blocks: an earlier one (9:00 -> #1) and a later one (11:00 -> #2).
  const first = createBlock({ label: 'Write report', startMin: 9 * 60, endMin: 10 * 60, colStart: 0, colSpan: 2, color: '#abc', source: 'todoist', sourceId: ID16 });
  const second = createBlock({ label: 'Call Bob', startMin: 11 * 60, endMin: 11 * 60 + 30, colStart: 0, colSpan: 1, color: '#cba', source: 'todoist', sourceId: 'AB12cd34EF56gh78' });
  const doc = usePlanner.getState().doc!;
  usePlanner.setState({ doc: { ...doc, blocks: [...doc.blocks, first, second] } });
});

describe('Planner barcodes (legend-only)', () => {
  it('tags every todoist block with #n and lists it in the legend', () => {
    render(<Planner />);
    // each #n appears twice: once on its block, once in the legend row.
    expect(screen.getAllByText('#1').length).toBe(2);
    expect(screen.getAllByText('#2').length).toBe(2);
    expect(screen.getAllByText('Write report').length).toBe(2); // block label + legend label
  });

  it('renders all barcodes in the legend and none inline on blocks', () => {
    render(<Planner />);
    expect(document.querySelectorAll('.legend svg.barcode').length).toBe(2);
    expect(document.querySelectorAll('.block__barcode').length).toBe(0);
    expect(document.querySelectorAll('svg.barcode').length).toBe(2); // all of them are in the legend
  });

  it('renders no #n tag or barcode for non-todoist (skeleton) blocks', () => {
    render(<Planner />);
    expect(screen.queryByText('#3')).toBeNull(); // only two todoist tasks exist
    expect(document.querySelectorAll('svg.barcode').length).toBe(2);
  });
});
