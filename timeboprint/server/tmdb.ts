import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  addDaysISO,
  computeAiringWatchDate,
  getShowTimeSlotsForWeekday,
  isoWeekdayFromDate,
  posterUrlForPath,
  resolveShowTitle,
} from '../shared/date.ts';
import type {
  AiringWeeklyInfo,
  AppLanguage,
  DayTvShowItem,
  IsoWeekday,
  TmdbMovieDetailsDTO,
  TmdbMovieSearchResultDTO,
  TmdbSearchResultDTO,
  TmdbShowDetailsDTO,
  TvDayResponse,
  TvShowConfig,
  TvShowMode,
  TvWeeklyResponse,
} from '../shared/types.ts';

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w342';
const POSTER_PATH_RE = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export class TmdbError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'TmdbError';
    this.status = status;
  }
}

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const tmdbCache = new Map<string, CacheEntry>();

export function clearTmdbCacheForTest(): void {
  tmdbCache.clear();
}

export function validatePosterPath(p: unknown): string | null {
  if (typeof p !== 'string') return null;
  const trimmed = p.trim();
  return POSTER_PATH_RE.test(trimmed) ? trimmed : null;
}

function isBearerToken(token: string): boolean {
  const t = token.trim();
  return t.includes('.') || t.length > 64;
}

async function tmdbFetchJson<T>(
  token: string,
  endpoint: string,
  params?: Record<string, string>,
  useCache = false,
): Promise<T> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new TmdbError('TMDB API key or Read Access Token is not configured.', 400);
  }

  const qs = new URLSearchParams(params ?? {});
  const bearer = isBearerToken(cleanToken);
  if (!bearer) {
    qs.set('api_key', cleanToken);
  }
  const cacheKey = `${endpoint}?${new URLSearchParams(params ?? {}).toString()}`;
  if (useCache) {
    const hit = tmdbCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.data as T;
    }
  }

  const qsStr = qs.toString();
  const url = `${TMDB_API_BASE}${endpoint}${qsStr ? `?${qsStr}` : ''}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      ...(bearer ? { Authorization: `Bearer ${cleanToken}` } : {}),
    },
  });

  if (!res.ok) {
    let msg = `TMDB request failed (${res.status})`;
    try {
      const body = (await res.json()) as { status_message?: string };
      if (body?.status_message) msg = `TMDB: ${body.status_message}`;
    } catch {
      // ignore non-JSON error body
    }
    throw new TmdbError(msg, res.status);
  }

  const data = (await res.json()) as T;
  if (useCache) {
    tmdbCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data });
  }
  return data;
}

interface RawSearchShow {
  id: number;
  name?: string;
  original_name?: string;
  first_air_date?: string;
  poster_path?: string | null;
}

interface RawSearchResponse {
  results?: RawSearchShow[];
}

export async function searchTmdbTv(
  token: string,
  query: string,
  lang?: string,
): Promise<TmdbSearchResultDTO[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await tmdbFetchJson<RawSearchResponse>(token, '/search/tv', {
    query: q,
    include_adult: 'false',
    language: lang === 'cs' ? 'cs-CZ' : 'en-US',
  });
  return (res.results ?? []).slice(0, 12).map((r) => {
    const posterPath = validatePosterPath(r.poster_path);
    const firstYear =
      typeof r.first_air_date === 'string' && r.first_air_date.length >= 4
        ? r.first_air_date.slice(0, 4)
        : null;
    return {
      tmdbId: r.id,
      name: r.name || r.original_name || `TMDB #${r.id}`,
      originalName: r.original_name || r.name || '',
      firstAirYear: firstYear,
      posterPath,
      posterUrl: posterUrlForPath(posterPath),
    };
  });
}

interface RawSearchMovie {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
}

interface RawMovieSearchResponse {
  results?: RawSearchMovie[];
}

export async function searchTmdbMovies(
  token: string,
  query: string,
  lang?: string,
): Promise<TmdbMovieSearchResultDTO[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await tmdbFetchJson<RawMovieSearchResponse>(token, '/search/movie', {
    query: q,
    include_adult: 'false',
    language: lang === 'cs' ? 'cs-CZ' : 'en-US',
  });
  return (res.results ?? []).slice(0, 10).map((r) => {
    const posterPath = validatePosterPath(r.poster_path);
    const releaseYear =
      typeof r.release_date === 'string' && r.release_date.length >= 4
        ? r.release_date.slice(0, 4)
        : null;
    return {
      tmdbId: r.id,
      title: r.title || r.original_title || `TMDB #${r.id}`,
      originalTitle: r.original_title || r.title || '',
      releaseYear,
      posterPath,
      posterUrl: posterUrlForPath(posterPath),
    };
  });
}

interface RawMovieDetails {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
  runtime?: number | null;
  translations?: {
    translations?: Array<{
      iso_639_1?: string;
      data?: { title?: string };
    }>;
  };
}

export async function fetchTmdbMovieDetails(
  token: string,
  tmdbId: number,
  lang?: string,
): Promise<TmdbMovieDetailsDTO> {
  const raw = await tmdbFetchJson<RawMovieDetails>(token, `/movie/${tmdbId}`, {
    language: lang === 'cs' ? 'cs-CZ' : 'en-US',
    append_to_response: 'translations',
  });
  const posterPath = validatePosterPath(raw.poster_path);
  const releaseYear =
    typeof raw.release_date === 'string' && raw.release_date.length >= 4
      ? raw.release_date.slice(0, 4)
      : null;
  const runtimeMin =
    typeof raw.runtime === 'number' && Number.isFinite(raw.runtime) && raw.runtime >= 30
      ? Math.min(300, Math.round(raw.runtime))
      : 120;
  const trans = raw.translations?.translations ?? [];
  const titleEn =
    trans.find((tr) => tr.iso_639_1 === 'en' && tr.data?.title?.trim())?.data?.title?.trim()
    || (lang !== 'cs' ? raw.title : undefined)
    || raw.original_title;
  const titleCs =
    trans.find((tr) => tr.iso_639_1 === 'cs' && tr.data?.title?.trim())?.data?.title?.trim()
    || (lang === 'cs' ? raw.title : undefined);
  return {
    tmdbId: raw.id,
    title: raw.title || raw.original_title || `TMDB #${tmdbId}`,
    originalTitle: raw.original_title || raw.title || '',
    ...(titleEn ? { titleEn } : {}),
    ...(titleCs ? { titleCs } : {}),
    releaseYear,
    posterPath,
    posterUrl: posterUrlForPath(posterPath),
    runtimeMin,
  };
}

interface RawEpisode {
  episode_number: number;
  season_number: number;
  air_date?: string | null;
  name?: string;
  runtime?: number | null;
}

interface RawSeasonSummary {
  season_number: number;
  episode_count?: number;
}

interface RawShowTranslation {
  iso_639_1?: string;
  data?: {
    name?: string;
  };
}

interface RawShowDetails {
  id: number;
  name?: string;
  original_name?: string;
  first_air_date?: string;
  poster_path?: string | null;
  episode_run_time?: number[];
  last_episode_to_air?: RawEpisode | null;
  next_episode_to_air?: RawEpisode | null;
  status?: string;
  seasons?: RawSeasonSummary[];
  translations?: {
    translations?: RawShowTranslation[];
  };
}

interface RawSeasonDetails {
  season_number: number;
  episodes?: RawEpisode[];
}

function clampRuntime(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.max(10, Math.min(240, Math.round(val)));
  }
  return 45;
}

function inferSuggestedMode(status: string): TvShowMode {
  const s = status.toLowerCase();
  if (s === 'ended' || s === 'canceled') return 'library';
  return 'airing';
}

export async function fetchTmdbShowDetails(
  token: string,
  tmdbId: number,
  lang?: string,
): Promise<TmdbShowDetailsDTO> {
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
    throw new TmdbError('Invalid TMDB show ID.', 400);
  }
  const raw = await tmdbFetchJson<RawShowDetails>(
    token,
    `/tv/${tmdbId}`,
    { language: 'en-US', append_to_response: 'translations' },
    true,
  );
  const posterPath = validatePosterPath(raw.poster_path);
  const firstYear =
    typeof raw.first_air_date === 'string' && raw.first_air_date.length >= 4
      ? raw.first_air_date.slice(0, 4)
      : null;
  const rawRuntime =
    raw.episode_run_time?.[0]
    ?? raw.last_episode_to_air?.runtime
    ?? raw.next_episode_to_air?.runtime;
  const status = raw.status || 'Returning Series';
  const nameEn = raw.name?.trim() || raw.original_name?.trim() || `TMDB #${raw.id}`;
  const csTr = raw.translations?.translations?.find(
    (tr) => tr.iso_639_1 === 'cs' && typeof tr.data?.name === 'string' && tr.data.name.trim(),
  );
  const nameCs = csTr?.data?.name?.trim() || undefined;
  const titleLang: AppLanguage = lang === 'cs' ? 'cs' : 'en';

  return {
    tmdbId: raw.id,
    name: titleLang === 'cs' ? nameCs || nameEn : nameEn,
    nameEn,
    ...(nameCs ? { nameCs } : {}),
    originalName: raw.original_name || raw.name || '',
    firstAirYear: firstYear,
    posterPath,
    posterUrl: posterUrlForPath(posterPath),
    runtimeMin: clampRuntime(rawRuntime),
    status,
    suggestedMode: inferSuggestedMode(status),
  };
}

function formatEpisodeCode(episodes: RawEpisode[]): string {
  const sorted = [...episodes].sort(
    (a, b) => a.season_number - b.season_number || a.episode_number - b.episode_number,
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const pad2 = (n: number) => String(Math.max(0, Math.trunc(n))).padStart(2, '0');
  if (sorted.length === 1) {
    return `S${pad2(first.season_number)}E${pad2(first.episode_number)}`;
  }
  if (first.season_number === last.season_number) {
    return `S${pad2(first.season_number)}E${pad2(first.episode_number)}–${pad2(last.episode_number)}`;
  }
  return `S${pad2(first.season_number)}E${pad2(first.episode_number)}+`;
}

async function resolveAiringShowForDate(
  token: string,
  show: TvShowConfig,
  dateISO: string,
  titleLang: AppLanguage,
): Promise<DayTvShowItem | null> {
  const details = await tmdbFetchJson<RawShowDetails>(
    token,
    `/tv/${show.tmdbId}`,
    { language: 'en-US' },
    true,
  );

  const allSeasons = details.seasons ?? [];
  const regularSeasons = allSeasons
    .filter((s) => s.season_number > 0)
    .sort((a, b) => a.season_number - b.season_number);
  const targetSeasons =
    regularSeasons.length > 0
      ? regularSeasons.slice(-2)
      : allSeasons.slice(-1);

  const matched: RawEpisode[] = [];
  for (const sec of targetSeasons) {
    const seasonData = await tmdbFetchJson<RawSeasonDetails>(
      token,
      `/tv/${show.tmdbId}/season/${sec.season_number}`,
      { language: 'en-US' },
      true,
    );
    for (const ep of seasonData.episodes ?? []) {
      if (typeof ep.air_date !== 'string' || !DATE_RE.test(ep.air_date)) continue;
      const watchDate = computeAiringWatchDate(
        ep.air_date,
        show.airOffsetDays,
        show.weekdays,
      );
      if (watchDate === dateISO) {
        matched.push({
          ...ep,
          season_number: ep.season_number ?? sec.season_number,
        });
      }
    }
  }

  if (matched.length === 0) return null;

  const first = matched[0];
  const totalRuntime =
    matched.length === 1
      ? clampRuntime(first.runtime ?? show.runtimeMin)
      : clampRuntime(
          matched.reduce((acc, ep) => acc + clampRuntime(ep.runtime ?? show.runtimeMin), 0),
        );

  return {
    showId: show.id,
    tmdbId: show.tmdbId,
    name: resolveShowTitle(show, titleLang),
    posterUrl: posterUrlForPath(show.posterPath),
    runtimeMin: totalRuntime,
    mode: 'airing',
    preferredTimeOfDay: getShowTimeSlotsForWeekday(show, isoWeekdayFromDate(dateISO))[0],
    episodeCode: formatEpisodeCode(matched),
    episodeName: first.name || undefined,
    airDate: first.air_date || undefined,
  };
}

export async function resolveTvDay(
  token: string | undefined,
  dateISO: string,
  shows: readonly TvShowConfig[],
  titleLang: AppLanguage = 'en',
): Promise<TvDayResponse> {
  const items: DayTvShowItem[] = [];
  const warnings: string[] = [];
  const weekday = isoWeekdayFromDate(dateISO);
  const cleanToken = token?.trim() ?? '';

  for (const show of shows) {
    if (show.status === 'waiting') continue;
    if (show.mode === 'library') {
      if (show.weekdays.includes(weekday)) {
        items.push({
          showId: show.id,
          tmdbId: show.tmdbId,
          name: resolveShowTitle(show, titleLang),
          posterUrl: posterUrlForPath(show.posterPath),
          runtimeMin: show.runtimeMin,
          mode: 'library',
          preferredTimeOfDay: getShowTimeSlotsForWeekday(show, weekday)[0],
        });
      }
      continue;
    }

    if (!cleanToken) {
      if (warnings.length === 0) {
        warnings.push('TMDB API key is not configured for airing TV shows.');
      }
      continue;
    }

    try {
      const hit = await resolveAiringShowForDate(cleanToken, show, dateISO, titleLang);
      if (hit) items.push(hit);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'TMDB lookup failed.';
      warnings.push(`${resolveShowTitle(show, titleLang)}: ${msg}`);
    }
  }

  return { date: dateISO, items, warnings };
}

export async function resolveAiringWeeklyInfo(
  token: string | undefined,
  shows: readonly TvShowConfig[],
  referenceDateISO: string,
): Promise<TvWeeklyResponse> {
  const airingWeekdays: Record<string, IsoWeekday[]> = {};
  const airingInfo: Record<string, AiringWeeklyInfo> = {};
  const cleanToken = token?.trim() ?? '';
  if (!cleanToken) return { date: referenceDateISO, airingWeekdays, airingInfo };

  const refWd = isoWeekdayFromDate(referenceDateISO);
  const weekMon = addDaysISO(referenceDateISO, -(refWd - 1));
  const weekSun = addDaysISO(weekMon, 6);

  const trackedShows = shows.filter((s) => s.mode === 'airing' || s.status === 'waiting');
  await Promise.allSettled(
    trackedShows.map(async (show) => {
      const details = await tmdbFetchJson<RawShowDetails>(
        cleanToken,
        `/tv/${show.tmdbId}`,
        { language: 'en-US' },
        true,
      );
      const allSeasons = details.seasons ?? [];
      const regularSeasons = allSeasons
        .filter((s) => s.season_number > 0)
        .sort((a, b) => a.season_number - b.season_number);
      const targetSeasons =
        regularSeasons.length > 0 ? regularSeasons.slice(-2) : allSeasons.slice(-1);

      const airDates: string[] = [];
      for (const sec of targetSeasons) {
        const seasonData = await tmdbFetchJson<RawSeasonDetails>(
          cleanToken,
          `/tv/${show.tmdbId}/season/${sec.season_number}`,
          { language: 'en-US' },
          true,
        );
        for (const ep of seasonData.episodes ?? []) {
          if (typeof ep.air_date === 'string' && DATE_RE.test(ep.air_date)) {
            airDates.push(ep.air_date);
          }
        }
      }
      if (airDates.length === 0) {
        const fallbackDates = [
          details.last_episode_to_air?.air_date,
          details.next_episode_to_air?.air_date,
        ].filter((d): d is string => typeof d === 'string' && DATE_RE.test(d));
        airDates.push(...fallbackDates);
      }

      airDates.sort();
      const watchDates = airDates.map((d) =>
        computeAiringWatchDate(d, show.airOffsetDays, show.weekdays),
      );

      const activeSet = new Set<IsoWeekday>();
      let nextWatchDate: string | null = null;
      for (const wdISO of watchDates) {
        if (wdISO >= weekMon && wdISO <= weekSun) {
          activeSet.add(isoWeekdayFromDate(wdISO));
        }
        if (wdISO >= referenceDateISO && (nextWatchDate === null || wdISO < nextWatchDate)) {
          nextWatchDate = wdISO;
        }
      }

      let derivedWeekdays: IsoWeekday[];
      if (show.weekdays.length > 0) {
        derivedWeekdays = [...show.weekdays];
      } else {
        const recent = watchDates.slice(-12);
        const counts = new Map<IsoWeekday, number>();
        for (const wdISO of recent) {
          const wd = isoWeekdayFromDate(wdISO);
          counts.set(wd, (counts.get(wd) ?? 0) + 1);
        }
        const threshold = recent.length >= 4 ? 2 : 1;
        const frequent = [...counts.entries()]
          .filter(([, c]) => c >= threshold)
          .map(([wd]) => wd);
        const chosen = frequent.length > 0 ? frequent : [...counts.keys()];
        derivedWeekdays = chosen.sort((a, b) => a - b);
      }

      const activeWeekdays = [...activeSet].sort((a, b) => a - b);
      airingWeekdays[show.id] = derivedWeekdays;
      airingInfo[show.id] = {
        weekdays: derivedWeekdays,
        activeWeekdays,
        isAiringThisWeek: activeWeekdays.length > 0,
        nextWatchDate,
      };
    }),
  );

  return { date: referenceDateISO, airingWeekdays, airingInfo };
}

export async function resolveAiringWeekdays(
  token: string | undefined,
  shows: readonly TvShowConfig[],
  referenceDateISO = '2026-12-16',
): Promise<Record<string, IsoWeekday[]>> {
  const res = await resolveAiringWeeklyInfo(token, shows, referenceDateISO);
  return res.airingWeekdays;
}

function contentTypeForPoster(posterPath: string): string {
  const ext = path.extname(posterPath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

export async function serveTmdbPoster(
  dataDir: string,
  rawPosterPath: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const posterPath = validatePosterPath(rawPosterPath);
  if (!posterPath) {
    throw new TmdbError('Invalid TMDB poster path.', 400);
  }
  const cacheFile = path.join(dataDir, 'posters', posterPath.slice(1));
  const contentType = contentTypeForPoster(posterPath);

  try {
    const buffer = await fs.readFile(cacheFile);
    return { buffer, contentType };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }

  const upstream = await fetch(`${TMDB_IMAGE_BASE}${posterPath}`);
  if (!upstream.ok) {
    throw new TmdbError(`TMDB image fetch failed (${upstream.status})`, upstream.status);
  }
  const buffer = Buffer.from(await upstream.arrayBuffer());
  await fs.mkdir(path.dirname(cacheFile), { recursive: true });
  const tmpFile = `${cacheFile}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpFile, buffer);
  await fs.rename(tmpFile, cacheFile);
  return { buffer, contentType };
}
