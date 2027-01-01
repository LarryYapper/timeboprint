import type {
  BookSearchResultDTO,
  BootstrapResponse,
  CalendarDayResponse,
  DayDoc,
  GoogleCalendarDTO,
  NormalizedTodoistTask,
  OnAirDayResponse,
  OnAirMovieItem,
  OnAirMoviesBrowseResponse,
  SecretsStatus,
  Settings,
  TmdbMovieDetailsDTO,
  TmdbMovieSearchResultDTO,
  TmdbSearchResultDTO,
  TmdbShowDetailsDTO,
  TodoistSyncResponse,
  TvDayResponse,
  TvWeeklyResponse,
  UpdateCheckResponse,
} from '../../shared/types.ts';

export interface NetworkInfoResponse {
  port: number;
  hostname: string;
  lanAccessEnabled: boolean;
  lanIps?: string[];
  lanUrls: string[];
  tailscaleIp?: string | null;
  tailscaleUrl: string | null;
  discoveryPort: number;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      cache: 'no-store',
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('Could not reach TimeboPrint local server.', 503);
  }
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Request failed (HTTP ${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export function getBrowserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export const api = {
  bootstrap(date: string): Promise<BootstrapResponse> {
    return request<BootstrapResponse>(`/api/bootstrap?date=${encodeURIComponent(date)}`);
  },

  getDay(date: string): Promise<DayDoc> {
    return request<DayDoc>(`/api/day/${encodeURIComponent(date)}`);
  },

  saveDay(doc: DayDoc): Promise<DayDoc> {
    return request<DayDoc>(`/api/day/${encodeURIComponent(doc.date)}`, {
      method: 'PUT',
      body: JSON.stringify(doc),
    });
  },

  saveSettings(patch: Partial<Settings>): Promise<Settings> {
    return request<Settings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  saveSecrets(patch: {
    todoistToken?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    tmdbApiKey?: string;
  }): Promise<SecretsStatus> {
    return request<SecretsStatus>('/api/secrets', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  disconnectGoogle(): Promise<SecretsStatus> {
    return request<SecretsStatus>('/api/auth/google/disconnect', { method: 'POST' });
  },

  listCalendars(): Promise<{ calendars: GoogleCalendarDTO[] }> {
    return request<{ calendars: GoogleCalendarDTO[] }>('/api/calendar/calendars');
  },

  syncCalendarDay(date: string, tz = getBrowserTimeZone()): Promise<CalendarDayResponse> {
    return request<CalendarDayResponse>(
      `/api/calendar/day?date=${encodeURIComponent(date)}&tz=${encodeURIComponent(tz)}`,
    );
  },

  syncTodoist(tz = getBrowserTimeZone()): Promise<TodoistSyncResponse> {
    return request<TodoistSyncResponse>(`/api/todoist/sync?tz=${encodeURIComponent(tz)}`);
  },

  searchTmdb(query: string, lang?: string): Promise<{ results: TmdbSearchResultDTO[] }> {
    const qs = new URLSearchParams({ q: query });
    if (lang) qs.set('lang', lang);
    return request<{ results: TmdbSearchResultDTO[] }>(`/api/tmdb/search?${qs.toString()}`);
  },

  getTmdbShowDetails(tmdbId: number, lang?: string): Promise<{ show: TmdbShowDetailsDTO }> {
    const qs = lang ? `?lang=${encodeURIComponent(lang)}` : '';
    return request<{ show: TmdbShowDetailsDTO }>(`/api/tmdb/show/${tmdbId}${qs}`);
  },

  searchTmdbMovies(query: string, lang?: string): Promise<{ results: TmdbMovieSearchResultDTO[] }> {
    const qs = new URLSearchParams({ q: query });
    if (lang) qs.set('lang', lang);
    return request<{ results: TmdbMovieSearchResultDTO[] }>(
      `/api/tmdb/movie/search?${qs.toString()}`,
    );
  },

  getTmdbMovieDetails(tmdbId: number, lang?: string): Promise<{ movie: TmdbMovieDetailsDTO }> {
    const qs = lang ? `?lang=${encodeURIComponent(lang)}` : '';
    return request<{ movie: TmdbMovieDetailsDTO }>(`/api/tmdb/movie/${tmdbId}${qs}`);
  },

  syncTvDay(date: string): Promise<TvDayResponse> {
    return request<TvDayResponse>(`/api/tv/day?date=${encodeURIComponent(date)}`);
  },

  connectOnAir(input: {
    serverUrl?: string;
    remoteUrl?: string;
    username?: string;
    password?: string;
    accessToken?: string;
  }): Promise<{ secretsStatus: SecretsStatus; pluginVersion: string | null; activeKind?: 'local' | 'remote' }> {
    return request<{ secretsStatus: SecretsStatus; pluginVersion: string | null; activeKind?: 'local' | 'remote' }>('/api/onair/connect', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateOnAirUrls(input: { serverUrl?: string; remoteUrl?: string }): Promise<SecretsStatus> {
    return request<SecretsStatus>('/api/onair/urls', {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  disconnectOnAir(): Promise<SecretsStatus> {
    return request<SecretsStatus>('/api/onair/disconnect', { method: 'POST' });
  },

  syncOnAirDay(date: string, tzOffsetMinutes = -new Date().getTimezoneOffset()): Promise<OnAirDayResponse> {
    const qs = new URLSearchParams({
      date,
      tzOffset: String(tzOffsetMinutes),
    });
    return request<OnAirDayResponse>(`/api/onair/day?${qs.toString()}`);
  },

  getOnAirMovies(date: string, tzOffsetMinutes = -new Date().getTimezoneOffset()): Promise<OnAirMoviesBrowseResponse> {
    const qs = new URLSearchParams({
      date,
      tzOffset: String(tzOffsetMinutes),
    });
    return request<OnAirMoviesBrowseResponse>(`/api/onair/movies?${qs.toString()}`);
  },

  searchOnAirMovies(
    query: string,
    date: string,
    tzOffsetMinutes = -new Date().getTimezoneOffset(),
  ): Promise<{ results: OnAirMovieItem[] }> {
    const qs = new URLSearchParams({
      q: query,
      date,
      tzOffset: String(tzOffsetMinutes),
    });
    return request<{ results: OnAirMovieItem[] }>(`/api/onair/movies/search?${qs.toString()}`);
  },

  setOnAirMovieWatchlist(
    movieId: string,
    inWatchlist: boolean,
    date: string,
    tzOffsetMinutes = -new Date().getTimezoneOffset(),
  ): Promise<{ ok: boolean; movieId: string; inWatchlist: boolean }> {
    const qs = new URLSearchParams({
      date,
      tzOffset: String(tzOffsetMinutes),
    });
    return request<{ ok: boolean; movieId: string; inWatchlist: boolean }>(
      `/api/onair/movies/watchlist/${encodeURIComponent(movieId)}?${qs.toString()}`,
      { method: inWatchlist ? 'PUT' : 'DELETE' },
    );
  },

  scheduleOnAirMovie(
    movieId: string,
    date: string,
    tzOffsetMinutes = -new Date().getTimezoneOffset(),
  ): Promise<{ ok: boolean; movieId: string; date: string }> {
    return request<{ ok: boolean; movieId: string; date: string }>('/api/onair/movies/schedule', {
      method: 'PUT',
      body: JSON.stringify({ movieId, date, tzOffset: tzOffsetMinutes }),
    });
  },

  unscheduleOnAirMovie(
    movieId: string,
    date: string,
    tzOffsetMinutes = -new Date().getTimezoneOffset(),
  ): Promise<{ ok: boolean; movieId: string; date: string }> {
    const qs = new URLSearchParams({
      date,
      tzOffset: String(tzOffsetMinutes),
    });
    return request<{ ok: boolean; movieId: string; date: string }>(
      `/api/onair/movies/schedule/${encodeURIComponent(movieId)}?${qs.toString()}`,
      { method: 'DELETE' },
    );
  },

  checkForUpdate(force = false): Promise<UpdateCheckResponse> {
    return request<UpdateCheckResponse>(`/api/app/update-check${force ? '?force=1' : ''}`);
  },

  getNetworkInfo(): Promise<NetworkInfoResponse> {
    return request<NetworkInfoResponse>('/api/network/info');
  },

  getTvWeeklySchedule(date?: string): Promise<TvWeeklyResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return request<TvWeeklyResponse>(`/api/tv/weekly${qs}`);
  },

  searchBooks(query: string): Promise<{ results: BookSearchResultDTO[] }> {
    return request<{ results: BookSearchResultDTO[] }>(
      `/api/books/search?q=${encodeURIComponent(query)}`,
    );
  },

  saveBookCover(input: {
    sourceUrl?: string;
    dataUrl?: string;
  }): Promise<{ coverUrl: string; filename: string }> {
    return request<{ coverUrl: string; filename: string }>('/api/books/cover', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createTodoistTask(input: {
    content: string;
    projectId?: string;
    priority?: 1 | 2 | 3 | 4;
    date: string;
    startMin: number;
    durationMin: number;
    timeZone?: string;
  }): Promise<{ task: NormalizedTodoistTask }> {
    return request<{ task: NormalizedTodoistTask }>('/api/todoist/tasks', {
      method: 'POST',
      body: JSON.stringify({ ...input, timeZone: input.timeZone ?? getBrowserTimeZone() }),
    });
  },

  scheduleTodoistTask(
    taskId: string,
    input: {
      action: 'schedule' | 'unschedule' | 'defer' | 'clear_due';
      date?: string;
      startMin?: number;
      durationMin?: number;
      isRecurring?: boolean;
      timeZone?: string;
    },
  ): Promise<{ ok: boolean; skippedRecurrence?: boolean }> {
    return request<{ ok: boolean; skippedRecurrence?: boolean }>(
      `/api/todoist/tasks/${encodeURIComponent(taskId)}/schedule`,
      {
        method: 'POST',
        body: JSON.stringify({ ...input, timeZone: input.timeZone ?? getBrowserTimeZone() }),
      },
    );
  },

  closeTodoistTask(taskId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/api/todoist/tasks/${encodeURIComponent(taskId)}/close`, {
      method: 'POST',
    });
  },

  deleteTodoistTask(taskId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/api/todoist/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    });
  },

  rollForwardSkeleton(fromDate: string): Promise<{ updatedDates: string[]; activeDay?: DayDoc }> {
    return request<{ updatedDates: string[]; activeDay?: DayDoc }>('/api/skeleton/roll-forward', {
      method: 'POST',
      body: JSON.stringify({ fromDate }),
    });
  },

  exportBackup(): Promise<unknown> {
    return request<unknown>('/api/backup/export');
  },

  importBackup(payload: unknown): Promise<{ settings: Settings; importedDays: number }> {
    return request<{ settings: Settings; importedDays: number }>('/api/backup/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  migrateLegacy(payload: {
    settings?: Record<string, unknown>;
    days?: Record<string, Record<string, unknown>>;
  }): Promise<{
    importedDays: number;
    migratedSettings: boolean;
    settings: Settings;
    secretsStatus: SecretsStatus;
  }> {
    return request('/api/migrate-legacy', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
