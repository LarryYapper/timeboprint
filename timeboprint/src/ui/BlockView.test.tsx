import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Planner } from './Planner';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
});

describe('BlockView interactions', () => {
  it('clicking a block selects it', async () => {
    const { container } = render(<Planner />);
    // The label sits in a pointer-events:none overlay, so a real click lands on the
    // coloured segment beneath; click that segment directly (jsdom does no hit-test).
    const block = container.querySelector('.block') as HTMLElement;
    await userEvent.click(block);
    expect(usePlanner.getState().selectedId).toBeTruthy();
  });
});
