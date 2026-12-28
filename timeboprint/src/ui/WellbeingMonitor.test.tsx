import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SecretsStatus } from '../../shared/types.ts';
import { api } from '../api/client';
import { CATEGORY, DEFAULT_SETTINGS, DEFAULT_SKELETON } from '../constants';
import { createBlock } from '../core/model';
import { resetStoreTimersForTest, usePlanner } from '../store/usePlanner';
import { Toolbar } from './Toolbar';

const SECRETS: SecretsStatus = {
  hasTodoistToken: false,
  todoistUserIdDetected: null,
  hasGoogleCredentials: false,
  googleClientId: '',
  googleConnected: false,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
};

const h = (hr: number, min = 0) => hr * 60 + min;

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  usePlanner.setState({
    doc: {
      date: '2026-12-14',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: DEFAULT_SKELETON.map((b) => ({ ...b })),
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'cs' },
    secretsStatus: SECRETS,
    selectedId: null,
    calendarSyncing: false,
    todoistSyncing: false,
    bannerError: null,
    warnings: [],
    taskSyncStatus: {},
    creator: null,
    hoveredWellbeingIssueId: null,
  });
});

describe('WellbeingMonitor & PrePrintCheckDialog', () => {
  it('shows live warning count on the toolbar pill and resolves snacks & breaks with 1-click actions', async () => {
    const doc = usePlanner.getState().doc!;
    usePlanner.setState({
      doc: {
        ...doc,
        blocks: [
          ...doc.blocks,
          createBlock({
            id: 'deep-1',
            label: 'Psaní diplomky',
            startMin: h(13),
            endMin: h(16),
            color: '#3077b5',
            source: 'manual',
          }),
        ],
      },
    });

    render(<Toolbar />);

    // 3 snack warnings (morning >3.5h, afternoon missing Svačina, evening missing Svačina) + 1 break warning (3h continuous work) = 4
    const pill = screen.getByRole('button', { name: 'Pauzy & jídlo (4)' });
    expect(pill).toBeInTheDocument();
    expect(pill).toHaveTextContent('1 pauza');
    expect(pill).toHaveTextContent('3 svačiny');

    await userEvent.click(pill);
    expect(screen.getByRole('dialog', { name: 'Hlídač pauz a svačin' })).toBeInTheDocument();
    expect(screen.getByText(/3 h práce v kuse bez pauzy/)).toBeInTheDocument();
    expect(screen.getByText(/Chybí odpolední svačina/)).toBeInTheDocument();
    expect(screen.getByText(/Chybí večerní svačina/)).toBeInTheDocument();

    // Click "+ Pauza 14:30" to split the 13:00-16:00 work streak
    await userEvent.click(screen.getByRole('button', { name: '+ Pauza 14:30' }));
    const insertedBreak = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.label === 'Pauza' && b.startMin === h(14, 30));
    expect(insertedBreak).toBeDefined();
    expect(insertedBreak?.color).toBe(CATEGORY.relax);

    // Click "Doplnit vše (3)" to insert the remaining snacks
    await userEvent.click(screen.getByRole('button', { name: 'Doplnit vše (3)' }));
    const okPill = screen.getByRole('button', { name: 'Pauzy & jídlo' });
    expect(okPill).toBeInTheDocument();
    expect(okPill).toHaveTextContent('Vše OK');
    expect(screen.getByText(/Skvělé — na dnešním archu máte naplánované pauzy i svačiny/)).toBeInTheDocument();
  });

  it('intercepts Tisk with a soft pre-print check when warnings exist, allowing Fix first or Print anyway', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<Toolbar />);

    await userEvent.click(screen.getByRole('button', { name: 'Tisk' }));
    expect(printSpy).not.toHaveBeenCalled();
    expect(
      screen.getByRole('dialog', { name: 'Kontrola před tiskem: pauzy a svačiny' }),
    ).toBeInTheDocument();

    // "Opravit nejdřív" dismisses without printing
    await userEvent.click(screen.getByRole('button', { name: 'Opravit nejdřív' }));
    expect(
      screen.queryByRole('dialog', { name: 'Kontrola před tiskem: pauzy a svačiny' }),
    ).not.toBeInTheDocument();
    expect(printSpy).not.toHaveBeenCalled();

    // Re-open Tisk and choose "Tisknout i tak"
    await userEvent.click(screen.getByRole('button', { name: 'Tisk' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tisknout i tak' }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Once all issues are fixed, clicking Tisk calls window.print() directly
    act(() => {
      usePlanner.getState().fixAllWellbeingIssues();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Tisk' }));
    expect(printSpy).toHaveBeenCalledTimes(2);
  });
});
