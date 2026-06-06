import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('BlockView interactions', () => {
  it('clicking a block selects it', async () => {
    render(<Planner />);
    const block = screen.getAllByText('Spánek')[0];
    await userEvent.click(block);
    expect(usePlanner.getState().selectedId).toBeTruthy();
  });
});
