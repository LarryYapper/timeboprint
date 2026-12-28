import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VersionBadge } from './VersionBadge';
import { formatPrintVersion, resolvePrintVersion } from '../core/printVersion';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  usePlanner.setState({
    doc: {
      date: '2026-12-18',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [
        { id: 'b1', label: 'Deep work', startMin: 9 * 60, endMin: 10 * 60, color: '#3077b5', source: 'manual' },
      ],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
  });
});

const printNow = () =>
  act(() => {
    window.dispatchEvent(new Event('afterprint'));
  });

describe('print versioning', () => {
  it('formats versions starting at v1.0', () => {
    expect(formatPrintVersion(0)).toBe('v1.0');
    expect(formatPrintVersion(3)).toBe('v1.3');
  });

  it('keeps the printed version on screen until the plan changes, and never bumps on identical reprints', async () => {
    render(<VersionBadge />);
    expect(screen.getByRole('button', { name: /Version v1\.0/ })).toBeInTheDocument();

    // First print → paper says v1.0, screen still says v1.0
    printNow();
    expect(screen.getByRole('button', { name: /Version v1\.0/ })).toBeInTheDocument();
    expect(resolvePrintVersion(usePlanner.getState().doc!).state).toBe('printed');

    // Reprint without changes → still v1.0, no new history entry
    printNow();
    expect(usePlanner.getState().doc?.printHistory).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Version v1\.0/ })).toBeInTheDocument();

    // Edit the plan → screen moves to v1.1 (changed, unprinted)
    act(() => {
      usePlanner.getState().edit('b1', { label: 'Deep work 2' });
    });
    expect(screen.getByRole('button', { name: /Version v1\.1/ })).toBeInTheDocument();
    expect(resolvePrintVersion(usePlanner.getState().doc!).state).toBe('changed');

    // Print v1.1 → matches paper again
    printNow();
    expect(usePlanner.getState().doc?.printHistory).toHaveLength(2);
    const badge = screen.getByRole('button', { name: /Version v1\.1/ });
    expect(resolvePrintVersion(usePlanner.getState().doc!).state).toBe('printed');

    await userEvent.click(badge);
    const dialog = screen.getByRole('dialog', { name: 'Version history' });
    expect(dialog).toHaveTextContent('Matches the printed version');
    expect(dialog).toHaveTextContent('v1.1');
    expect(dialog).toHaveTextContent('v1.0');
  });
});
