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
  vi.spyOn(api, 'getNetworkInfo').mockResolvedValue({
    port: 5173,
    hostname: 'test-host',
    lanAccessEnabled: true,
    lanUrls: ['http://192.168.1.50:5173'],
    tailscaleUrl: null,
    discoveryPort: 5174,
  });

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
    const first = render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.mouseDown(first.container.querySelector('.dialog')!);
    expect(closed).toBe(true);
    first.unmount();

    closed = false;
    const second = render(<SettingsDialog onClose={() => { closed = true; }} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toBe(true);
    second.unmount();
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

  it('fetches /api/network/info on open and displays LAN + Tailscale URLs, copy buttons, QR SVG, and Android TV note', async () => {
    vi.spyOn(api, 'getNetworkInfo').mockResolvedValue({
      port: 5173,
      hostname: 'studio-pc',
      lanAccessEnabled: true,
      lanIps: ['192.168.1.42'],
      lanUrls: ['http://192.168.1.42:5173'],
      tailscaleIp: '100.88.12.34',
      tailscaleUrl: 'http://100.88.12.34:5173',
      discoveryPort: 5174,
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<SettingsDialog onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Integrations' }));

    expect(await screen.findByText('http://192.168.1.42:5173')).toBeInTheDocument();
    expect(screen.getByText('http://100.88.12.34:5173')).toBeInTheDocument();
    expect(screen.getByText('studio-pc')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'QR code for http://192.168.1.42:5173' })).toBeInTheDocument();
    expect(screen.getByText(/UDP port 5174/i)).toBeInTheDocument();

    // Switch QR code source to Tailscale
    await userEvent.click(screen.getByRole('button', { name: 'Tailscale' }));
    expect(screen.getByRole('img', { name: 'QR code for http://100.88.12.34:5173' })).toBeInTheDocument();

    // Copy button copies LAN URL and displays Copied feedback
    const copyBtns = screen.getAllByRole('button', { name: 'Copy' });
    await userEvent.click(copyBtns[0]);
    expect(writeText).toHaveBeenCalledWith('http://192.168.1.42:5173');
    expect(await screen.findByRole('button', { name: /Copied/i })).toBeInTheDocument();
  });

  it('falls back gracefully to current origin when /api/network/info is unavailable', async () => {
    vi.spyOn(api, 'getNetworkInfo').mockRejectedValue(new Error('Not found'));

    render(<SettingsDialog onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Integrations' }));

    expect(await screen.findByText(/Server network info is unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /QR code for http/i })).toBeInTheDocument();
  });

  it('checks Windows Firewall status in CompanionPairingCard and allows one-click firewall setup', async () => {
    vi.spyOn(api, 'getNetworkInfo').mockResolvedValue({
      port: 5173,
      discoveryPort: 5174,
      lanAccessEnabled: true,
      hostname: 'WIN-PC',
      lanUrls: ['http://192.168.1.82:5173'],
      tailscaleUrl: null,
    });

    const listeners: Array<(e: { data: unknown }) => void> = [];
    const checkFirewall = vi.fn(() => {
      listeners.forEach((fn) =>
        fn({
          data: {
            type: 'firewall-status',
            payload: {
              allowed: false,
              tcpAllowed: false,
              udpAllowed: false,
              allowsPublic: false,
              hasPublicNetwork: true,
              httpPort: 5173,
              udpPort: 5174,
            },
          },
        }),
      );
    });
    const allowFirewall = vi.fn(() => {
      listeners.forEach((fn) =>
        fn({
          data: {
            type: 'firewall-status',
            payload: {
              allowed: true,
              tcpAllowed: true,
              udpAllowed: true,
              allowsPublic: true,
              hasPublicNetwork: true,
              httpPort: 5173,
              udpPort: 5174,
            },
          },
        }),
      );
    });

    window.timeboDesktop = {
      platform: 'windows',
      version: '2.0.4',
      installUpdate: vi.fn(),
      checkFirewall,
      allowFirewall,
    };
    window.chrome = {
      webview: {
        addEventListener: (_event, fn) => listeners.push(fn),
        removeEventListener: (_event, fn) => {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        },
      },
    };

    try {
      render(<SettingsDialog onClose={() => {}} />);
      await userEvent.click(screen.getByRole('tab', { name: 'Integrations' }));

      const allowBtn = await screen.findByRole('button', { name: /Allow in Windows Firewall/i });
      expect(checkFirewall).toHaveBeenCalledTimes(1);

      await userEvent.click(allowBtn);
      expect(allowFirewall).toHaveBeenCalledTimes(1);
      expect(await screen.findByText(/Windows Firewall allowed \(TCP 5173, UDP 5174\)/i)).toBeInTheDocument();
    } finally {
      delete window.timeboDesktop;
      delete window.chrome;
    }
  });
});
