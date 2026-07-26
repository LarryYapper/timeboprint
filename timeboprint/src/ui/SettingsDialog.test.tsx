import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsDialog } from './SettingsDialog';
import { usePlanner } from '../store/usePlanner';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

describe('SettingsDialog', () => {
  it('edits the start hour', async () => {
    render(<SettingsDialog onClose={() => {}} />);
    const start = screen.getByLabelText('Start hour');
    await userEvent.clear(start);
    await userEvent.type(start, '5');
    expect(usePlanner.getState().doc?.startHour).toBe(5);
  });

  it('closes when the backdrop is clicked', () => {
    let closed = false;
    const { container } = render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.mouseDown(container.querySelector('.dialog')!); // backdrop itself
    expect(closed).toBe(true);
  });

  it('does not close when the card is clicked', () => {
    let closed = false;
    const { container } = render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.mouseDown(container.querySelector('.dialog__card')!);
    expect(closed).toBe(false);
  });

  it('closes when Escape is pressed', () => {
    let closed = false;
    render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toBe(true);
  });
});

describe('SettingsDialog todoist token', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('writes the typed token into settings', () => {
    render(<SettingsDialog onClose={() => {}} />);
    const field = screen.getByLabelText('Todoist API token');
    fireEvent.change(field, { target: { value: 'abc123' } });
    expect(usePlanner.getState().settings.todoistToken).toBe('abc123');
  });

  it('parses excluded projects into a trimmed list', () => {
    render(<SettingsDialog onClose={() => {}} />);
    const field = screen.getByLabelText('Excluded Todoist projects');
    fireEvent.change(field, { target: { value: 'Zvykovník, Work' } });
    expect(usePlanner.getState().settings.excludedTodoistProjects).toEqual(['Zvykovník', 'Work']);
  });
});

describe('SettingsDialog restore colours', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlanner.getState().openDate('2026-06-07');
  });

  it('restores the default task palette', () => {
    usePlanner.getState().updateSettings({ taskPalette: ['#000000'] });
    render(<SettingsDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /restore default colou?rs/i }));
    expect(usePlanner.getState().settings.taskPalette).toEqual(DEFAULT_SETTINGS.taskPalette);
  });
});
