import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Planner } from './Planner';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { createBlock } from '../core/model';
import { DEFAULT_SETTINGS } from '../constants';

const ID16 = '6X7rfFVPjhvv84XG';

beforeEach(() => {
  resetStoreTimersForTest();
  const first = createBlock({ label: 'Write report', startMin: 9 * 60, endMin: 10 * 60, color: '#abc', source: 'todoist', sourceId: ID16 });
  const second = createBlock({ label: 'Call Bob', startMin: 11 * 60, endMin: 11 * 60 + 30, color: '#cba', source: 'todoist', sourceId: 'AB12cd34EF56gh78' });
  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [first, second],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: DEFAULT_SETTINGS,
  });
});

describe('Planner barcodes (1D Code 128 legend)', () => {
  it('tags every todoist block with #n and lists it in the legend', () => {
    render(<Planner />);
    expect(screen.getAllByText('#1').length).toBe(2);
    expect(screen.getAllByText('#2').length).toBe(2);
    expect(screen.getAllByText('Write report').length).toBe(2);
  });

  it('renders all barcodes in the legend and none inline on blocks', () => {
    render(<Planner />);
    expect(document.querySelectorAll('.legend svg.barcode').length).toBe(2);
    expect(document.querySelectorAll('.block__barcode').length).toBe(0);
    expect(document.querySelectorAll('svg.barcode').length).toBe(2);
  });
});
