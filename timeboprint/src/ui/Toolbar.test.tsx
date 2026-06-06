import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toolbar } from './Toolbar';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

describe('Toolbar', () => {
  it('navigates to the next day', async () => {
    render(<Toolbar />);
    await userEvent.click(screen.getByLabelText('Next day'));
    expect(usePlanner.getState().doc?.date).toBe('2026-06-04');
  });

  it('adds a block', async () => {
    render(<Toolbar />);
    const before = usePlanner.getState().doc!.blocks.length;
    await userEvent.click(screen.getByText('Add block'));
    expect(usePlanner.getState().doc!.blocks.length).toBe(before + 1);
  });
});
