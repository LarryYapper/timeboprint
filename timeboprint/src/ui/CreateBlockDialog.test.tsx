import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateBlockDialog } from './CreateBlockDialog';
import { usePlanner } from '../store/usePlanner';

beforeEach(() => {
  localStorage.clear();
  usePlanner.getState().openDate('2026-06-03');
  usePlanner.setState({ creatorPrefill: null });
});

describe('CreateBlockDialog', () => {
  it('renders nothing while the creator is closed', () => {
    const { container } = render(<CreateBlockDialog />);
    expect(container.querySelector('.dialog')).toBeNull();
  });

  it('prefills the time and drops the caret AFTER it so typing appends', () => {
    usePlanner.getState().openCreator(15 * 60); // 15:00 → prefill "1500 "
    render(<CreateBlockDialog />);
    const input = screen.getByLabelText('New block') as HTMLInputElement;
    expect(input.value).toBe('1500 ');
    // The whole point of the fix: nothing is selected, caret sits at the end.
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
  });

  it('appends the typed label to the prefilled time and creates the block', async () => {
    usePlanner.getState().openCreator(15 * 60);
    render(<CreateBlockDialog />);
    const input = screen.getByLabelText('New block') as HTMLInputElement;
    await userEvent.type(input, 'Focus 30');
    expect(input.value).toBe('1500 Focus 30'); // appended, not overwritten
    await userEvent.click(screen.getByText('Add'));

    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.startMin).toBe(15 * 60);
    expect(added.label).toBe('Focus');
    expect(added.endMin - added.startMin).toBe(30);
    expect(usePlanner.getState().creatorPrefill).toBeNull(); // popup closed
  });

  it('submits on Enter', async () => {
    usePlanner.getState().openCreator(9 * 60);
    render(<CreateBlockDialog />);
    const input = screen.getByLabelText('New block') as HTMLInputElement;
    await userEvent.type(input, 'Gym{Enter}');
    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.startMin).toBe(9 * 60);
    expect(added.label).toBe('Gym');
  });

  it('cancels on Escape without creating a block', async () => {
    usePlanner.getState().openCreator(9 * 60);
    render(<CreateBlockDialog />);
    const before = usePlanner.getState().doc!.blocks.length;
    const input = screen.getByLabelText('New block') as HTMLInputElement;
    await userEvent.type(input, 'Nope{Escape}');
    expect(usePlanner.getState().creatorPrefill).toBeNull();
    expect(usePlanner.getState().doc!.blocks.length).toBe(before);
  });

  it('cancels when the backdrop is clicked', () => {
    usePlanner.getState().openCreator(9 * 60);
    const { container } = render(<CreateBlockDialog />);
    const backdrop = container.querySelector('.dialog') as HTMLElement;
    fireEvent.mouseDown(backdrop); // target === currentTarget → dismiss
    expect(usePlanner.getState().creatorPrefill).toBeNull();
  });
});
