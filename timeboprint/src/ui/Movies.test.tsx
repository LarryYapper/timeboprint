import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SecretsStatus } from '../../shared/types.ts';
import { api } from '../api/client';
import * as bookColor from '../core/bookColor';
import { DEFAULT_SETTINGS, DEFAULT_SKELETON } from '../constants';
import { resetStoreTimersForTest, usePlanner } from '../store/usePlanner';
import { MoviesDialog } from './MoviesDialog';
import { Planner } from './Planner';
import { Toolbar } from './Toolbar';

const SECRETS: SecretsStatus = {
  hasTodoistToken: false,
  todoistUserIdDetected: null,
  hasGoogleCredentials: false,
  googleClientId: '',
  googleConnected: false,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
  hasTmdbKey: true,
};

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  vi.spyOn(api, 'saveSettings').mockImplementation(async (patch) => ({
    ...usePlanner.getState().settings,
    ...patch,
  }));
  usePlanner.setState({
    doc: {
      date: '2026-12-17',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: DEFAULT_SKELETON.map((b) => ({ ...b })),
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      language: 'cs',
      tvTitleLanguage: 'en',
      tvShows: [],
      books: [],
    },
    secretsStatus: SECRETS,
    birthdays: [],
    upcomingBirthdays: { today: [], nextWeek: [], thisMonth: [] },
    allDayEvents: [],
    todoistTasks: [],
    todoistProjects: [],
    tvAiringByDate: {},
    selectedId: null,
  });
});

describe('Evening Movies (+ Film) watchlist & scheduling', () => {
  it('opens + Film dialog, saves to watchlist, schedules movie tonight with poster miniature & snapped runtime, and cleans up on block removal', async () => {
    vi.spyOn(api, 'searchTmdbMovies').mockResolvedValue({
      results: [
        {
          tmdbId: 438631,
          title: 'Dune',
          originalTitle: 'Dune',
          releaseYear: '2021',
          posterPath: '/dune2021.jpg',
          posterUrl: '/api/tmdb/poster?path=%2Fdune2021.jpg',
        },
      ],
    });
    vi.spyOn(api, 'getTmdbMovieDetails').mockResolvedValue({
      movie: {
        tmdbId: 438631,
        title: 'Dune',
        originalTitle: 'Dune',
        titleEn: 'Dune',
        titleCs: 'Duna',
        releaseYear: '2021',
        posterPath: '/dune2021.jpg',
        posterUrl: '/api/tmdb/poster?path=%2Fdune2021.jpg',
        runtimeMin: 155,
      },
    });
    vi.spyOn(bookColor, 'extractPaletteFromImageUrl').mockResolvedValue({
      dominantColor: '#c44536',
      palette: ['#c44536', '#e6c276'],
    });

    function Harness() {
      const [moviesOpen, setMoviesOpen] = useState(false);
      return (
        <>
          <Toolbar onOpenMovies={() => setMoviesOpen(true)} />
          <Planner onOpenMovies={() => setMoviesOpen(true)} />
          {moviesOpen && <MoviesDialog onClose={() => setMoviesOpen(false)} />}
        </>
      );
    }

    const { container } = render(<Harness />);
    const addMovieBtn = screen.getByRole('button', { name: 'Film' });
    await userEvent.click(addMovieBtn);

    await userEvent.type(
      screen.getByPlaceholderText(/Hledat film na TMDB/i),
      'Dune',
    );
    await screen.findByText('Dune');

    // Save to watchlist first
    await userEvent.click(screen.getByRole('button', { name: '+ Seznam' }));
    const watchlist = usePlanner.getState().settings.movieWatchlist ?? [];
    expect(watchlist).toHaveLength(1);
    expect(watchlist[0].runtimeMin).toBe(155);

    // Schedule for tonight from watchlist
    const watchBtns = screen.getAllByRole('button', { name: 'Večer' });
    await userEvent.click(watchBtns[watchBtns.length - 1]);

    // Scheduled evening block with 155 -> 150 min snapped runtime, poster coverUrl, and dominant poster color
    const initialState = usePlanner.getState();
    expect(initialState.selectedId).toBeNull();
    const movieBlock = initialState.doc!.blocks.find((b) => b.sourceId === 'movie:438631');
    expect(movieBlock).toBeDefined();
    expect(movieBlock?.label).toBe('Dune');
    expect(movieBlock!.endMin - movieBlock!.startMin).toBe(150);
    expect(movieBlock?.startMin).toBe(20 * 60);
    expect(movieBlock?.coverUrl).toBe('/api/tmdb/poster?path=%2Fdune2021.jpg');

    await waitFor(() => {
      const s = usePlanner.getState();
      const updated = s.doc!.blocks.find((b) => b.id === movieBlock!.id);
      expect(updated?.color).toBe('#c44536');
      expect(updated?.lockColor).toBe(true);
      expect(s.colorMap[movieBlock!.id]).toBe('#c44536');
    });

    // Today's upper-right movie corner shows the poster inside the unified watch shelf without a caption title below it
    expect(usePlanner.getState().doc!.movies).toHaveLength(1);
    expect(container.querySelector('.tv-shelf .movie-card__poster')).not.toBeNull();
    expect(container.querySelector('.tv-shelf')?.textContent).toBe('');
    expect(container.querySelector('.block__cover')).not.toBeNull();

    // Deleting the scheduled movie block also clears today's corner poster
    act(() => {
      usePlanner.getState().remove(movieBlock!.id);
    });
    expect(usePlanner.getState().doc!.movies).toHaveLength(0);
    expect(container.querySelector('.tv-shelf .movie-card')).toBeNull();
  });

  it('syncs On Air watchlist & recently added movies, toggles watchlist, and schedules onto grid when On Air is connected', async () => {
    usePlanner.setState({
      secretsStatus: {
        ...SECRETS,
        hasTmdbKey: false,
        onAirConnected: true,
        onAirServerUrl: 'http://192.168.1.50:8096',
      },
    });

    vi.spyOn(api, 'getOnAirMovies').mockResolvedValue({
      date: '2026-12-17',
      watchlist: [
        {
          movieId: '11111111-1111-1111-1111-111111111111',
          title: 'Arrival',
          releaseYear: '2016',
          runtimeMin: 116,
          posterUrl: '/api/onair/image?itemId=11111111-1111-1111-1111-111111111111',
          isPlayed: false,
          inWatchlist: true,
          scheduledDates: [],
        },
      ],
      recentlyAdded: [
        {
          movieId: '22222222-2222-2222-2222-222222222222',
          title: 'Anora',
          releaseYear: '2024',
          runtimeMin: 139,
          posterUrl: '/api/onair/image?itemId=22222222-2222-2222-2222-222222222222',
          isPlayed: false,
          inWatchlist: false,
          scheduledDates: [],
        },
      ],
      scheduledToday: [],
    });
    const setWatchlistSpy = vi
      .spyOn(api, 'setOnAirMovieWatchlist')
      .mockResolvedValue({ ok: true, movieId: '22222222-2222-2222-2222-222222222222', inWatchlist: true });
    const scheduleSpy = vi
      .spyOn(api, 'scheduleOnAirMovie')
      .mockResolvedValue({ ok: true, movieId: '11111111-1111-1111-1111-111111111111', date: '2026-12-17' });
    vi.spyOn(bookColor, 'extractPaletteFromImageUrl').mockResolvedValue({
      dominantColor: '#2d5a7b',
      palette: ['#2d5a7b'],
    });

    const onClose = vi.fn();
    render(<MoviesDialog onClose={onClose} />);

    // Both Watchlist and Recently Added movies load from On Air
    expect(await screen.findByText('Arrival')).toBeTruthy();
    expect(await screen.findByText('Anora')).toBeTruthy();
    expect(screen.getByPlaceholderText(/Hledat film v Jellyfinu/i)).toBeTruthy();

    // Add Anora from Recently Added to On Air watchlist
    await userEvent.click(screen.getByRole('button', { name: '+ Seznam' }));
    expect(setWatchlistSpy).toHaveBeenCalledWith(
      '22222222-2222-2222-2222-222222222222',
      true,
      '2026-12-17',
    );

    // Schedule Arrival tonight onto grid & sync to On Air (Anora was prepended to watchlist, so Arrival is now index 1)
    const tonightBtns = screen.getAllByRole('button', { name: 'Večer' });
    await userEvent.click(tonightBtns[1]);

    expect(scheduleSpy).toHaveBeenCalledWith('11111111-1111-1111-1111-111111111111', '2026-12-17');
    const movieBlock = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.sourceId === 'movie:onair:11111111-1111-1111-1111-111111111111');
    expect(movieBlock).toBeDefined();
    expect(movieBlock?.label).toBe('Arrival');
    expect(movieBlock!.endMin - movieBlock!.startMin).toBe(120);
    expect(movieBlock?.coverUrl).toBe('/api/onair/image?itemId=11111111-1111-1111-1111-111111111111');
    expect(onClose).toHaveBeenCalled();
  });
});
