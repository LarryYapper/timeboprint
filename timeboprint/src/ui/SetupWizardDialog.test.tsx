import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DEFAULT_SETTINGS } from '../constants';
import { usePlanner } from '../store/usePlanner';
import { SetupWizardDialog } from './SetupWizardDialog';

describe('SetupWizardDialog', () => {
  beforeEach(() => {
    usePlanner.setState({
      doc: {
        date: '2026-12-28',
        startHour: 6,
        endHour: 23,
        title: 'TimeboPrint',
        quote: '',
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
        hasTmdbKey: false,
        onAirConnected: false,
        onAirServerUrl: '',
        onAirRemoteUrl: '',
        onAirUsername: '',
      },
    });
  });

  it('walks through Basics (theme + palettes), Routines, and Integrations (Todoist -> GCal -> On Air with explainer & port 8096)', async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const setRange = vi.fn();
    const saveSkeletonAndRollForward = vi.fn().mockResolvedValue(undefined);
    usePlanner.setState({ updateSettings, setRange, saveSkeletonAndRollForward });

    const onClose = vi.fn();
    const onOpenSettings = vi.fn();
    render(<SetupWizardDialog onClose={onClose} onOpenSettings={onOpenSettings} />);

    // Step 1: Basics, Theme (with print-white note), Color Palettes
    expect(screen.getByText('Welcome to TimeboPrint')).toBeInTheDocument();
    expect(screen.getByText(/printing always uses a clean white paper background/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dark' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Swiss Bold/i })).toBeInTheDocument();

    // Step 2: Routines & breaks
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+ Add routine/i })).toBeInTheDocument();

    // Step 3: Integrations (Todoist -> Google Calendar -> On Air with explainer, download link & port 8096)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Step 3 of 3')).toBeInTheDocument();
    expect(screen.getByText('What is On Air for Jellyfin?')).toBeInTheDocument();
    const dlLink = screen.getByRole('link', { name: /Download On Air/i });
    expect(dlLink).toHaveAttribute('href', 'https://github.com/LarryYapper/on-air-for-jellyfin/releases');
    const localPortInput = screen.getByLabelText('Local URL (Home LAN) port') as HTMLInputElement;
    expect(localPortInput.value).toBe('8096');

    fireEvent.click(screen.getByRole('button', { name: 'Start planning' }));
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({ setupCompleted: true });
      expect(saveSkeletonAndRollForward).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });
});
