import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SecretsStatus } from '../../shared/types.ts';
import { api } from '../api/client';
import * as bookColor from '../core/bookColor';
import { CATEGORY, DEFAULT_SETTINGS, DEFAULT_SKELETON } from '../constants';
import { resetStoreTimersForTest, usePlanner } from '../store/usePlanner';
import { Planner } from './Planner';
import { TvShowsDialog } from './TvShowsDialog';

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
      date: '2026-12-15', // Tuesday (iso weekday 2)
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: DEFAULT_SKELETON.map((b) => ({ ...b })),
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'cs', tvShows: [] },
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

describe('TV Shows masthead & 1-click evening scheduling', () => {
  it('keeps masthead clean when no shows match today, and renders upper-right posters + 1-click scheduling when matched', async () => {
    const { container, rerender } = render(<Planner />);
    expect(container.querySelector('.page__tv-corner')).toBeNull();

    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvShows: [
            {
              id: 'show-1',
              tmdbId: 1408,
              name: 'Dr. House',
              posterPath: '/house.jpg',
              runtimeMin: 45,
              mode: 'library',
              weekdays: [2], // Tuesday
              airOffsetDays: 1,
            },
            {
              id: 'show-2',
              tmdbId: 1220,
              name: 'Graham Norton',
              posterPath: '/graham.jpg',
              runtimeMin: 45,
              mode: 'airing',
              weekdays: [],
              airOffsetDays: 1,
            },
          ],
        },
        tvAiringByDate: {
          '2026-12-15': [
            {
              showId: 'show-2',
              tmdbId: 1220,
              name: 'Graham Norton',
              posterUrl: '/api/tmdb/poster?path=%2Fgraham.jpg',
              runtimeMin: 45,
              mode: 'airing',
              episodeCode: 'S32E10',
            },
          ],
        },
      });
    });
    rerender(<Planner />);

    expect(screen.getByAltText('Dr. House')).toBeInTheDocument();
    expect(screen.getByAltText('Graham Norton')).toBeInTheDocument();
    expect(screen.getByText('S32E10')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: /Graham Norton — Naplánovat na večer/i }),
    );
    const added = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.sourceId === 'tv:show-2');
    expect(added).toBeDefined();
    expect(added?.label).toBe('Graham Norton · S32E10');
    expect(added?.startMin).toBe(21 * 60);
    expect(added?.endMin).toBe(21 * 60 + 45);
    expect(added?.color).toBe(CATEGORY.relax);
  });

  it('defaults to 7x3 poster matrix with drag-and-drop across days & time-of-day, docked inspector, EN/CS pill, and List sorting', async () => {
    vi.spyOn(api, 'searchTmdb').mockResolvedValue({
      results: [
        {
          tmdbId: 9999,
          name: 'Zelda Show',
          originalName: 'Zelda Show',
          firstAirYear: '2024',
          posterPath: '/zelda.jpg',
          posterUrl: '/api/tmdb/poster?path=%2Fzelda.jpg',
        },
      ],
    });
    vi.spyOn(api, 'getTmdbShowDetails').mockResolvedValue({
      show: {
        tmdbId: 9999,
        name: 'Zelda Show',
        nameEn: 'Zelda Show',
        nameCs: 'Zelda seriál',
        originalName: 'Zelda Show',
        firstAirYear: '2024',
        posterPath: '/zelda.jpg',
        posterUrl: '/api/tmdb/poster?path=%2Fzelda.jpg',
        runtimeMin: 30,
        status: 'Ended',
        suggestedMode: 'library',
      },
    });

    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'show-s',
              tmdbId: 4552,
              name: 'Scrubs',
              nameEn: 'Scrubs',
              nameCs: 'Scrubs: Doktůrci',
              posterPath: '/scrubs.jpg',
              runtimeMin: 22,
              mode: 'library',
              weekdays: [2],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
            {
              id: 'show-1',
              tmdbId: 1408,
              name: 'House',
              nameEn: 'House',
              nameCs: 'Dr. House',
              posterPath: '/house.jpg',
              runtimeMin: 45,
              mode: 'library',
              weekdays: [2],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
          ],
        },
      });
    });

    const { container } = render(<TvShowsDialog onClose={() => {}} />);

    // Defaults to 7x3 Weekly Matrix
    expect(screen.getByRole('button', { name: 'Týden' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Ráno')).toBeInTheDocument();
    expect(screen.getByText('Odpoledne')).toBeInTheDocument();
    expect(screen.getByText('Večer')).toBeInTheDocument();

    // Drag-and-drop House poster from Tue Evening -> Thu Afternoon (updates both weekday AND time-of-day!)
    const houseTile = screen.getByAltText('House').closest('.tv-tile')!;
    const thuAftCell = container.querySelector('[data-weekday="4"][data-tod="afternoon"]')!;
    await act(async () => {
      fireEvent.dragStart(houseTile);
      fireEvent.dragOver(thuAftCell);
      fireEvent.drop(thuAftCell);
    });
    const movedHouse = usePlanner.getState().settings.tvShows?.find((s) => s.id === 'show-1');
    expect(movedHouse?.weekdays).toEqual([4]);
    expect(movedHouse?.preferredTimeOfDay).toBe('afternoon');

    // Alt+drag House from Thu Afternoon -> Fri Afternoon (copies to [4, 5])
    const houseTileThu = screen.getByAltText('House').closest('.tv-tile')!;
    const friAftCell = container.querySelector('[data-weekday="5"][data-tod="afternoon"]')!;
    await act(async () => {
      fireEvent.dragStart(houseTileThu);
      fireEvent.dragOver(friAftCell);
      fireEvent(
        friAftCell,
        new MouseEvent('drop', { bubbles: true, cancelable: true, altKey: true }),
      );
    });
    expect(
      usePlanner.getState().settings.tvShows?.find((s) => s.id === 'show-1')?.weekdays,
    ).toEqual([4, 5]);

    // Drag-and-drop a NEW show from TMDB search directly onto Wed Morning
    await userEvent.type(
      screen.getByPlaceholderText(/Hledat seriál na TMDB/i),
      'Zelda',
    );
    const zeldaResult = (await screen.findByText('Zelda Show')).closest('.tv-search__row')!;
    const wedMornCell = container.querySelector('[data-weekday="3"][data-tod="morning"]')!;
    await act(async () => {
      fireEvent.dragStart(zeldaResult);
      fireEvent.dragOver(wedMornCell);
      fireEvent.drop(wedMornCell);
    });
    const zeldaSaved = usePlanner.getState().settings.tvShows?.find((s) => s.tmdbId === 9999);
    expect(zeldaSaved?.weekdays).toEqual([3]);
    expect(zeldaSaved?.preferredTimeOfDay).toBe('morning');
    // Right-column side inspector opens for the newly dropped show
    expect(container.querySelector('.tv-side-col .tv-side-inspector')).not.toBeNull();

    // Switch to List view -> newly added Zelda Show pinned at top, existing House & Scrubs alphabetical
    await userEvent.click(screen.getByRole('button', { name: 'Seznam' }));
    const titles = Array.from(container.querySelectorAll('.tv-manage-item__title')).map(
      (el) => el.textContent,
    );
    expect(titles).toEqual(['Zelda Show', 'House', 'Scrubs']);
    expect(screen.getByText('Nový')).toBeInTheDocument();

    // Toggle EN -> CS titles
    await userEvent.click(screen.getByRole('button', { name: 'CS' }));
    expect(usePlanner.getState().settings.tvTitleLanguage).toBe('cs');
    expect(screen.getByText('Dr. House')).toBeInTheDocument();
    expect(screen.getByText('Scrubs: Doktůrci')).toBeInTheDocument();
  });

  it('schedules a show with preferredTimeOfDay set to morning/afternoon into the right window', async () => {
    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'show-morn',
              tmdbId: 1408,
              name: 'House',
              nameEn: 'House',
              nameCs: 'Dr. House',
              posterPath: '/house.jpg',
              runtimeMin: 45,
              mode: 'library',
              weekdays: [2],
              airOffsetDays: 1,
              preferredTimeOfDay: 'morning',
            },
          ],
        },
      });
    });

    render(<Planner />);
    await userEvent.click(
      screen.getByRole('button', { name: /House — Naplánovat na ráno/i }),
    );
    const added = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.sourceId === 'tv:show-morn');
    expect(added).toBeDefined();
    expect(added?.startMin).toBe(8 * 60 + 30);
    expect(added?.endMin).toBe(9 * 60 + 15);
  });

  it('renders active airing posters with live coral frame and hiatus airing posters muted in the 7x3 matrix', async () => {
    vi.spyOn(api, 'getTvWeeklySchedule').mockResolvedValue({
      date: '2026-12-15',
      airingWeekdays: { 'air-daily': [2, 3], 'air-snl': [7] },
      airingInfo: {
        'air-daily': {
          weekdays: [2, 3],
          activeWeekdays: [2, 3],
          isAiringThisWeek: true,
          nextWatchDate: '2026-12-15',
        },
        'air-snl': {
          weekdays: [7],
          activeWeekdays: [],
          isAiringThisWeek: false,
          nextWatchDate: '2027-01-17',
        },
      },
    });

    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'air-daily',
              tmdbId: 2224,
              name: 'The Daily Show',
              nameEn: 'The Daily Show',
              posterPath: '/daily.jpg',
              runtimeMin: 30,
              mode: 'airing',
              weekdays: [],
              airOffsetDays: 1,
              preferredTimeOfDay: 'morning',
            },
            {
              id: 'air-snl',
              tmdbId: 1667,
              name: 'Saturday Night Live',
              nameEn: 'Saturday Night Live',
              posterPath: '/snl.jpg',
              runtimeMin: 60,
              mode: 'airing',
              weekdays: [],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
          ],
        },
      });
    });

    const { container } = render(<TvShowsDialog onClose={() => {}} />);
    const wedMornCell = container.querySelector('[data-weekday="3"][data-tod="morning"]')!;
    const sunEveCell = container.querySelector('[data-weekday="7"][data-tod="evening"]')!;

    await waitFor(() => {
      expect(wedMornCell.querySelector('.tv-tile--airing')).not.toBeNull();
    });
    expect(wedMornCell.querySelector('.tv-tile__badge--live')).not.toBeNull();

    // Hiatus show renders desaturated with pause badge
    expect(sunEveCell.querySelector('.tv-tile--hiatus')).not.toBeNull();
    expect(sunEveCell.querySelector('.tv-tile__badge--hiatus')).not.toBeNull();

    // Toggling "Skrýt pauzy" hides the hiatus show while keeping the active show visible
    await userEvent.click(screen.getByRole('button', { name: 'Skrýt pauzy' }));
    expect(usePlanner.getState().settings.tvHideHiatus).toBe(true);
    expect(sunEveCell.querySelector('.tv-tile--hiatus')).toBeNull();
    expect(wedMornCell.querySelector('.tv-tile--airing')).not.toBeNull();
  });

  it('renders corner duration totals and proportional segmented micro-bars per cell, excluding hiatus shows', async () => {
    vi.spyOn(api, 'getTvWeeklySchedule').mockResolvedValue({
      date: '2026-12-15',
      airingWeekdays: { 'air-hiatus': [7] },
      airingInfo: {
        'air-hiatus': {
          weekdays: [7],
          activeWeekdays: [],
          isAiringThisWeek: false,
          nextWatchDate: '2027-01-17',
        },
      },
    });

    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'morn-1',
              tmdbId: 101,
              name: 'Daily Short',
              nameEn: 'Daily Short',
              posterPath: '/short.jpg',
              runtimeMin: 30,
              mode: 'library',
              weekdays: [1],
              airOffsetDays: 1,
              preferredTimeOfDay: 'morning',
            },
            {
              id: 'eve-1',
              tmdbId: 102,
              name: 'Alpha Drama',
              nameEn: 'Alpha Drama',
              posterPath: '/alpha.jpg',
              runtimeMin: 45,
              mode: 'library',
              weekdays: [1],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
            {
              id: 'eve-2',
              tmdbId: 103,
              name: 'Beta Drama',
              nameEn: 'Beta Drama',
              posterPath: '/beta.jpg',
              runtimeMin: 55,
              mode: 'library',
              weekdays: [1],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
            {
              id: 'air-hiatus',
              tmdbId: 104,
              name: 'Paused Late Show',
              nameEn: 'Paused Late Show',
              posterPath: '/paused.jpg',
              runtimeMin: 60,
              mode: 'airing',
              weekdays: [],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
          ],
        },
      });
    });

    const { container } = render(<TvShowsDialog onClose={() => {}} />);

    // Monday Morning: 30m / 45m budget -> ok, 1 segment at 66.67%
    const monMorn = container.querySelector('[data-weekday="1"][data-tod="morning"]')!;
    expect(monMorn.querySelector('.tv-cell-total--ok')?.textContent).toBe('30m');
    const mornSegs = monMorn.querySelectorAll<HTMLElement>('.tv-cell-bar__seg');
    expect(mornSegs).toHaveLength(1);
    expect(parseFloat(mornSegs[0].style.width)).toBeCloseTo((30 / 45) * 100, 1);

    // Monday Evening: 45m + 55m = 100m > 90m budget -> over, 2 proportional segments (45% & 55%)
    const monEve = container.querySelector('[data-weekday="1"][data-tod="evening"]')!;
    expect(monEve.querySelector('.tv-cell-total--over')?.textContent).toBe('1h 40m');
    const eveSegs = monEve.querySelectorAll<HTMLElement>('.tv-cell-bar__seg');
    expect(eveSegs).toHaveLength(2);
    expect(parseFloat(eveSegs[0].style.width)).toBeCloseTo(45, 1);
    expect(parseFloat(eveSegs[1].style.width)).toBeCloseTo(55, 1);

    // Hovering a segment highlights both the segment and its matching poster tile
    fireEvent.mouseEnter(eveSegs[0]);
    expect(eveSegs[0].classList.contains('is-active')).toBe(true);
    expect(screen.getByAltText('Alpha Drama').closest('.tv-tile')?.classList.contains('is-hovered')).toBe(true);

    // Empty cell stays completely clean
    const tueAft = container.querySelector('[data-weekday="2"][data-tod="afternoon"]')!;
    expect(tueAft.querySelector('.tv-cell-total')).toBeNull();
    expect(tueAft.querySelector('.tv-cell-bar')).toBeNull();

    // Hiatus-only cell (Sunday Evening) excludes hiatus show from active duration & bar
    const sunEve = container.querySelector('[data-weekday="7"][data-tod="evening"]')!;
    await waitFor(() => {
      expect(sunEve.querySelector('.tv-tile--hiatus')).not.toBeNull();
    });
    expect(sunEve.querySelector('.tv-cell-total')).toBeNull();
    expect(sunEve.querySelector('.tv-cell-bar')).toBeNull();
  });

  it('colors scheduled TV show blocks using the dominant poster color and locks it', async () => {
    vi.spyOn(bookColor, 'extractPaletteFromImageUrl').mockResolvedValue({
      dominantColor: '#2a6f97',
      palette: ['#2a6f97', '#eca621'],
    });

    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'show-color',
              tmdbId: 1408,
              name: 'House',
              nameEn: 'House',
              posterPath: '/house.jpg',
              runtimeMin: 45,
              mode: 'library',
              weekdays: [2],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
          ],
        },
      });
    });

    render(<Planner />);
    await userEvent.click(
      screen.getByRole('button', { name: /House — Naplánovat na večer/i }),
    );

    await waitFor(() => {
      const state = usePlanner.getState();
      const block = state.doc!.blocks.find((b) => b.sourceId === 'tv:show-color');
      expect(block?.color).toBe('#2a6f97');
      expect(block?.lockColor).toBe(true);
      expect(state.colorMap[block!.id]).toBe('#2a6f97');
    });
  });

  it('supports two different part-of-day slots across weekdays and on the same day, and removes only the targeted slot', async () => {
    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'show-multi',
              tmdbId: 4552,
              name: 'Scrubs',
              nameEn: 'Scrubs',
              posterPath: '/scrubs.jpg',
              runtimeMin: 22,
              mode: 'library',
              weekdays: [1, 5],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
          ],
        },
      });
    });

    const { container } = render(<TvShowsDialog onClose={() => {}} />);

    // Drag Monday Evening -> Monday Morning: Monday moves to Morning while Friday stays in Evening!
    const monEve = container.querySelector('[data-weekday="1"][data-tod="evening"]')!;
    const monMorn = container.querySelector('[data-weekday="1"][data-tod="morning"]')!;
    const friEve = container.querySelector('[data-weekday="5"][data-tod="evening"]')!;
    const monTile = monEve.querySelector('.tv-tile')!;

    await act(async () => {
      fireEvent.dragStart(monTile);
      fireEvent.dragOver(monMorn);
      fireEvent.drop(monMorn);
    });
    expect(monMorn.querySelector('.tv-tile')).not.toBeNull();
    expect(monEve.querySelector('.tv-tile')).toBeNull();
    expect(friEve.querySelector('.tv-tile')).not.toBeNull();

    // Click Monday Morning tile -> side inspector opens showing BOTH Po and Pá rows, with Po focused!
    await userEvent.click(monMorn.querySelector('.tv-tile__btn')!);
    expect(container.querySelector('.tv-side-col .tv-inspector-day-pill.is-focused')?.textContent).toBe('Po');
    expect(container.querySelector('.tv-side-col [data-inspector-weekday="1"]')).not.toBeNull();
    expect(container.querySelector('.tv-side-col [data-inspector-weekday="5"]')).not.toBeNull();
    const inspectorTodGroup = container.querySelector('.tv-side-col [aria-label="Scrubs Po time of day"]')!;
    const eveToggle = Array.from(inspectorTodGroup.querySelectorAll('button')).find(
      (b) => b.textContent === 'Večer',
    )!;
    await userEvent.click(eveToggle);

    // Now Scrubs appears in BOTH Monday Morning AND Monday Evening while Friday stays Evening only!
    expect(monMorn.querySelector('.tv-tile')).not.toBeNull();
    expect(monEve.querySelector('.tv-tile')).not.toBeNull();
    expect(
      usePlanner.getState().settings.tvShows?.[0].weekdayTimeSlots?.[1],
    ).toEqual(['morning', 'evening']);
    expect(
      usePlanner.getState().settings.tvShows?.[0].weekdayTimeSlots?.[5] ?? ['evening'],
    ).toEqual(['evening']);

    // Removing × from Monday Morning leaves Monday Evening intact
    const rmMornBtn = monMorn.querySelector('.tv-tile__rm')!;
    await userEvent.click(rmMornBtn);
    expect(monMorn.querySelector('.tv-tile')).toBeNull();
    expect(monEve.querySelector('.tv-tile')).not.toBeNull();
    expect(usePlanner.getState().settings.tvShows?.[0].weekdays).toEqual([1, 5]);

    // Drag the tile's + duplicate handle (no Alt/Ctrl key!) onto Wed Afternoon -> duplicates onto Wed while keeping Mon & Fri!
    const dupHandle = monEve.querySelector('.tv-tile__dup')!;
    const wedAft = container.querySelector('[data-weekday="3"][data-tod="afternoon"]')!;
    await act(async () => {
      fireEvent.dragStart(dupHandle);
      fireEvent.dragOver(wedAft);
      fireEvent.drop(wedAft);
    });
    expect(wedAft.querySelector('.tv-tile')).not.toBeNull();
    expect(monEve.querySelector('.tv-tile')).not.toBeNull();
    expect(usePlanner.getState().settings.tvShows?.[0].weekdays).toEqual([1, 3, 5]);

    // Drag the inspector poster onto Sat Morning -> duplicates onto Sat as well!
    const inspPoster = container.querySelector('.tv-side-col .tv-insp__poster-drag')!;
    const satMorn = container.querySelector('[data-weekday="6"][data-tod="morning"]')!;
    await act(async () => {
      fireEvent.dragStart(inspPoster);
      fireEvent.dragOver(satMorn);
      fireEvent.drop(satMorn);
    });
    expect(satMorn.querySelector('.tv-tile')).not.toBeNull();
    expect(usePlanner.getState().settings.tvShows?.[0].weekdays).toEqual([1, 3, 5, 6]);
  });

  it('moves a show to the Waiting shelf out of the schedule and restores it back to its original days', async () => {
    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          tvTitleLanguage: 'en',
          tvShows: [
            {
              id: 'show-wait',
              tmdbId: 9001,
              name: 'Severance',
              nameEn: 'Severance',
              posterPath: '/sev.jpg',
              runtimeMin: 50,
              mode: 'library',
              weekdays: [5],
              airOffsetDays: 1,
              preferredTimeOfDay: 'evening',
            },
          ],
        },
      });
    });

    const { container } = render(<TvShowsDialog onClose={() => {}} />);
    const friEve = container.querySelector('[data-weekday="5"][data-tod="evening"]')!;
    expect(friEve.querySelector('.tv-tile')).not.toBeNull();

    // Open inspector and click "Čekám na řadu"
    await userEvent.click(friEve.querySelector('.tv-tile__btn')!);
    await userEvent.click(screen.getByRole('button', { name: 'Čekám na řadu' }));

    // Show vanishes from weekly matrix and appears in "Čekám (1)" tab
    expect(friEve.querySelector('.tv-tile')).toBeNull();
    expect(usePlanner.getState().settings.tvShows?.[0].status).toBe('waiting');
    const waitingTab = screen.getByRole('button', { name: 'Čekám (1)' });
    await userEvent.click(waitingTab);

    expect(screen.getByText('Severance')).toBeInTheDocument();
    expect(screen.getByText('Bez oznámeného data')).toBeInTheDocument();

    // Restore back to schedule -> returns to Friday Evening
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit do rozvrhu' }));
    expect(usePlanner.getState().settings.tvShows?.[0].status).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Týden' }));
    expect(
      container.querySelector('[data-weekday="5"][data-tod="evening"] .tv-tile'),
    ).not.toBeNull();
  });
});
