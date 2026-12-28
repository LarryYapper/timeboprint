import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsDialog } from './SettingsDialog';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  localStorage.clear();
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  vi.spyOn(api, 'saveSettings').mockImplementation(async (p) => ({ ...usePlanner.getState().settings, ...p }));
  vi.spyOn(api, 'saveSecrets').mockResolvedValue({
    hasTodoistToken: true,
    todoistUserIdDetected: 'u1',
    hasGoogleCredentials: true,
    googleClientId: 'cid',
    googleConnected: false,
    googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
  });
  vi.spyOn(api, 'syncTodoist').mockResolvedValue({ tasks: [], projects: [], detectedUserId: 'u1', warnings: [] });

  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
    secretsStatus: {
      hasTodoistToken: false,
      todoistUserIdDetected: null,
      hasGoogleCredentials: false,
      googleClientId: '',
      googleConnected: false,
      googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
    },
    todoistProjects: [
      { id: 'p1', name: 'Work', color: '#4073ff' },
      { id: 'p2', name: '🔄 Zvykovník', color: '#299438' },
    ],
    calendars: [],
  });
});

describe('SettingsDialog', () => {
  it('edits the start hour safely', async () => {
    render(<SettingsDialog onClose={() => {}} />);
    const start = screen.getByLabelText('Start hour');
    await userEvent.clear(start);
    await userEvent.type(start, '5');
    expect(usePlanner.getState().doc?.startHour).toBe(5);
  });

  it('closes when backdrop is clicked or Escape is pressed', () => {
    let closed = false;
    const { container } = render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.mouseDown(container.querySelector('.dialog')!);
    expect(closed).toBe(true);

    closed = false;
    render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toBe(true);
  });

  it('saves Todoist token explicitly via Save token button', async () => {
    render(<SettingsDialog onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Integrations' }));
    const field = screen.getByLabelText('Todoist API token');
    fireEvent.change(field, { target: { value: 'abc123' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save token' }));
    expect(api.saveSecrets).toHaveBeenCalledWith({ todoistToken: 'abc123' });
  });

  it('updates Todoist project rule dropdown by project ID', async () => {
    render(<SettingsDialog onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Integrations' }));
    const sel = screen.getByLabelText('Rule for 🔄 Zvykovník') as HTMLSelectElement;
    expect(sel.value).toBe('excluded');
    await userEvent.selectOptions(sel, 'assigned_only');
    expect(usePlanner.getState().settings.todoistProjectRules['p2']).toBe('assigned_only');
  });

  it('restores only default task palette without wiping custom routines', async () => {
    const customSkel = [{ id: 'c1', label: 'My Custom Routine', startMin: 420, endMin: 480, color: '#111111', source: 'skeleton' as const }];
    usePlanner.setState({
      settings: { ...DEFAULT_SETTINGS, language: 'en', skeleton: customSkel, taskPalette: ['#000000'] },
    });
    render(<SettingsDialog onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /restore default task palette/i }));
    expect(usePlanner.getState().settings.taskPalette).toEqual(DEFAULT_SETTINGS.taskPalette);
    expect(usePlanner.getState().settings.skeleton).toEqual(customSkel);
  });

  it('defaults to Czech and allows toggling language to English in Settings', async () => {
    usePlanner.setState({ settings: DEFAULT_SETTINGS });
    render(<SettingsDialog onClose={() => {}} />);
    expect(screen.getByText('Nastavení')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Čeština' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(usePlanner.getState().settings.language).toBe('en');
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('allows configuring default Morning / Afternoon / Evening watch times in the TV & Movies tab', async () => {
    render(<SettingsDialog onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: 'TV & Movies' }));
    const eveningInput = screen.getByLabelText(/Default insert times.*Evening/i);
    fireEvent.change(eveningInput, { target: { value: '20:30' } });
    expect(usePlanner.getState().settings.tvDefaultTimes?.evening).toBe(20 * 60 + 30);
  });
});
