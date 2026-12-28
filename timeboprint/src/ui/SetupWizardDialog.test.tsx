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

  it('walks through all 3 steps and marks setupCompleted on finish', async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const setRange = vi.fn();
    usePlanner.setState({ updateSettings, setRange });

    const onClose = vi.fn();
    const onOpenSettings = vi.fn();
    render(<SetupWizardDialog onClose={onClose} onOpenSettings={onOpenSettings} />);

    expect(screen.getByText('Welcome to TimeboPrint')).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Local URL (Home LAN)')).toBeInTheDocument();
    expect(screen.getByLabelText('Remote access URL (Tailscale / Public, optional)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Step 3 of 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start planning' }));
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({ setupCompleted: true });
      expect(onClose).toHaveBeenCalled();
    });
  });
});
