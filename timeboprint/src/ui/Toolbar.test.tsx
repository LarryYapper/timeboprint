import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toolbar } from './Toolbar';
import { usePlanner } from '../store/usePlanner';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

describe('Toolbar', () => {
  it('navigates to the next day', async () => {
    render(<Toolbar />);
    await userEvent.click(screen.getByLabelText('Next day'));
    expect(usePlanner.getState().doc?.date).toBe('2026-06-04');
  });

  it('opens the block creator prefilled with the day start', async () => {
    render(<Toolbar />);
    expect(usePlanner.getState().creatorPrefill).toBeNull();
    await userEvent.click(screen.getByText('Add block'));
    // Default day starts at 06:00, and no block is created until the popup commits.
    expect(usePlanner.getState().creatorPrefill).toBe('0600 ');
  });

  it('opens the block creator via the Q keyboard shortcut', async () => {
    render(<Toolbar />);
    await userEvent.keyboard('q');
    expect(usePlanner.getState().creatorPrefill).toBe('0600 ');
  });
});

describe('Toolbar import status', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('shows an importing indicator when importing is true', () => {
    usePlanner.setState({ importing: true });
    render(<Toolbar />);
    expect(screen.getByText(/importing/i)).toBeInTheDocument();
  });

  it('shows a dismissible error banner when importError is set', async () => {
    usePlanner.setState({ importError: 'Todoist rejected the token.' });
    render(<Toolbar />);
    expect(screen.getByText('Todoist rejected the token.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(usePlanner.getState().importError).toBeNull();
  });
});

describe('Toolbar Todoist refresh', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.setState({ settings: DEFAULT_SETTINGS });
    usePlanner.getState().openDate('2026-06-07');
  });
  afterEach(() => vi.restoreAllMocks());

  it('hides the refresh button when no token is set', () => {
    render(<Toolbar />);
    expect(screen.queryByRole('button', { name: /todoist/i })).toBeNull();
  });

  it('shows the refresh button when a token is set and triggers a re-import on click', async () => {
    usePlanner.getState().updateSettings({ todoistToken: 'TOK' });
    const spy = vi.spyOn(usePlanner.getState(), 'refreshImport').mockImplementation(() => {});
    render(<Toolbar />);
    await userEvent.click(screen.getByRole('button', { name: /todoist/i }));
    expect(spy).toHaveBeenCalled();
  });
});
