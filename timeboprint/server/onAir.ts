import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  DayMovieItem,
  DayTvShowItem,
  OnAirDayResponse,
  OnAirMovieItem,
  OnAirMoviesBrowseResponse,
  TvTimeOfDay,
} from '../shared/types.ts';

const REQUEST_TIMEOUT_MS = 12_000;
const LOCAL_PROBE_TIMEOUT_MS = 2_500;
const REMOTE_PROBE_TIMEOUT_MS = 6_000;
const ENDPOINT_CACHE_TTL_MS = 60_000;
const GUID_OR_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const TAG_RE = /^[A-Za-z0-9_-]{1,64}$/;

export class OnAirError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'OnAirError';
    this.status = status;
  }
}

export interface OnAirEndpoints {
  serverUrl?: string;
  remoteUrl?: string;
}

export interface ResolvedEndpoint {
  activeUrl: string;
  kind: 'local' | 'remote';
}

const resolvedEndpointCache = new Map<string, { resolved: ResolvedEndpoint; expiresAt: number }>();

export function clearOnAirEndpointCache(): void {
  resolvedEndpointCache.clear();
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) throw new OnAirError('Jellyfin server URL is required.', 400);
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new OnAirError('Invalid Jellyfin server URL. Include http:// or https://.', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new OnAirError('Jellyfin server URL must use http:// or https://.', 400);
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function normalizeOptionalServerUrl(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  return normalizeServerUrl(raw);
}

function buildAuthHeader(token?: string): string {
  const base = 'MediaBrowser Client="TimeboPrint", Device="TimeboPrint", DeviceId="timeboprint-companion", Version="1.0.0"';
  return token ? `${base}, Token="${token}"` : base;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new OnAirError('Jellyfin server timed out.', 504);
    }
    throw new OnAirError('Could not reach Jellyfin server.', 502);
  } finally {
    clearTimeout(timer);
  }
}

async function probeEndpoint(baseUrl: string, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/System/Info/Public`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      timeoutMs,
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Resolves the active Jellyfin server URL using local-first failover to remote (Tailscale / Public),
 * mirroring On Air's ServerConnectionResolver.
 */
export async function resolveOnAirEndpoint(
  endpoints: OnAirEndpoints,
  opts?: { forceProbe?: boolean; localTimeoutMs?: number; remoteTimeoutMs?: number },
): Promise<ResolvedEndpoint> {
  const localUrl = normalizeOptionalServerUrl(endpoints.serverUrl);
  const remoteUrl = normalizeOptionalServerUrl(endpoints.remoteUrl);

  if (!localUrl && !remoteUrl) {
    throw new OnAirError('Enter at least a Local (Home LAN) or Remote (Tailscale / Public) Jellyfin URL.', 400);
  }

  // If only one URL is configured, use it directly without extra probe overhead
  if (localUrl && !remoteUrl) return { activeUrl: localUrl, kind: 'local' };
  if (!localUrl && remoteUrl) return { activeUrl: remoteUrl, kind: 'remote' };

  const cacheKey = `${localUrl}|${remoteUrl}`;
  if (!opts?.forceProbe) {
    const cached = resolvedEndpointCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.resolved;
    }
  }

  const localOk = await probeEndpoint(localUrl, opts?.localTimeoutMs ?? LOCAL_PROBE_TIMEOUT_MS);
  if (localOk) {
    const resolved: ResolvedEndpoint = { activeUrl: localUrl, kind: 'local' };
    resolvedEndpointCache.set(cacheKey, { resolved, expiresAt: Date.now() + ENDPOINT_CACHE_TTL_MS });
    return resolved;
  }

  const remoteOk = await probeEndpoint(remoteUrl, opts?.remoteTimeoutMs ?? REMOTE_PROBE_TIMEOUT_MS);
  if (remoteOk) {
    const resolved: ResolvedEndpoint = { activeUrl: remoteUrl, kind: 'remote' };
    resolvedEndpointCache.set(cacheKey, { resolved, expiresAt: Date.now() + ENDPOINT_CACHE_TTL_MS });
    return resolved;
  }

  resolvedEndpointCache.delete(cacheKey);
  throw new OnAirError(
    `Could not reach Jellyfin on Home LAN (${localUrl}) or Remote (${remoteUrl}).`,
    502,
  );
}

/**
 * Runs a Jellyfin HTTP request against the active endpoint; if both local & remote are configured
 * and the cached endpoint fails with a network/502/504 error, automatically fails over to the other.
 */
async function fetchFromOnAir(
  endpoints: OnAirEndpoints,
  pathAndQuery: string,
  init: RequestInit,
): Promise<{ res: Response; activeUrl: string; kind: 'local' | 'remote' }> {
  const primary = await resolveOnAirEndpoint(endpoints);
  try {
    const res = await fetchWithTimeout(`${primary.activeUrl}${pathAndQuery}`, init);
    return { res, activeUrl: primary.activeUrl, kind: primary.kind };
  } catch (err) {
    const localUrl = normalizeOptionalServerUrl(endpoints.serverUrl);
    const remoteUrl = normalizeOptionalServerUrl(endpoints.remoteUrl);
    if (!localUrl || !remoteUrl) throw err;

    const fallbackUrl = primary.kind === 'local' ? remoteUrl : localUrl;
    const fallbackKind: 'local' | 'remote' = primary.kind === 'local' ? 'remote' : 'local';
    const cacheKey = `${localUrl}|${remoteUrl}`;
    resolvedEndpointCache.delete(cacheKey);

    const res = await fetchWithTimeout(`${fallbackUrl}${pathAndQuery}`, init);
    resolvedEndpointCache.set(cacheKey, {
      resolved: { activeUrl: fallbackUrl, kind: fallbackKind },
      expiresAt: Date.now() + ENDPOINT_CACHE_TTL_MS,
    });
    return { res, activeUrl: fallbackUrl, kind: fallbackKind };
  }
}

export interface OnAirAuthResult {
  serverUrl: string;
  remoteUrl: string;
  activeUrl: string;
  activeKind: 'local' | 'remote';
  accessToken: string;
  userId: string;
  username: string;
  pluginVersion: string | null;
}

export async function authenticateOnAir(input: {
  serverUrl?: string;
  remoteUrl?: string;
  username?: string;
  password?: string;
  accessToken?: string;
}): Promise<OnAirAuthResult> {
  const serverUrl = normalizeOptionalServerUrl(input.serverUrl);
  const remoteUrl = normalizeOptionalServerUrl(input.remoteUrl);
  const resolved = await resolveOnAirEndpoint({ serverUrl, remoteUrl }, { forceProbe: true });

  let accessToken = input.accessToken?.trim() ?? '';
  let userId = '';
  let username = input.username?.trim() ?? '';

  if (!accessToken) {
    if (!username) {
      throw new OnAirError('Jellyfin username or access token is required.', 400);
    }
    const authRes = await fetchWithTimeout(`${resolved.activeUrl}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: buildAuthHeader(),
      },
      body: JSON.stringify({ Username: username, Pw: input.password ?? '' }),
    });
    if (authRes.status === 401 || authRes.status === 403) {
      throw new OnAirError('Invalid Jellyfin username or password.', 401);
    }
    if (!authRes.ok) {
      throw new OnAirError(`Jellyfin sign-in failed (HTTP ${authRes.status}).`, authRes.status);
    }
    const authJson = (await authRes.json()) as {
      AccessToken?: string;
      User?: { Id?: string; Name?: string };
    };
    accessToken = authJson.AccessToken ?? '';
    userId = authJson.User?.Id ?? '';
    username = authJson.User?.Name ?? username;
    if (!accessToken) {
      throw new OnAirError('Jellyfin did not return an access token.', 502);
    }
  }

  // Verify the On Air plugin is installed & accessible with this token
  const statusRes = await fetchWithTimeout(`${resolved.activeUrl}/OnAir/Status`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Emby-Token': accessToken,
      Authorization: buildAuthHeader(accessToken),
    },
  });
  if (statusRes.status === 401 || statusRes.status === 403) {
    throw new OnAirError('Jellyfin token was rejected by On Air. Sign in with a user account.', 401);
  }
  if (statusRes.status === 404) {
    throw new OnAirError('On Air plugin was not found on this Jellyfin server (/OnAir/Status returned 404).', 404);
  }
  if (!statusRes.ok) {
    throw new OnAirError(`On Air status check failed (HTTP ${statusRes.status}).`, statusRes.status);
  }
  const statusJson = (await statusRes.json()) as { version?: string };

  return {
    serverUrl,
    remoteUrl,
    activeUrl: resolved.activeUrl,
    activeKind: resolved.kind,
    accessToken,
    userId,
    username: username || 'Jellyfin',
    pluginVersion: typeof statusJson.version === 'string' ? statusJson.version : null,
  };
}

interface RawOnAirItem {
  kind?: string;
  dayPart?: string;
  itemId?: string;
  seriesId?: string | null;
  episodeId?: string | null;
  title?: string;
  subtitle?: string | null;
  episodeCode?: string | null;
  runtimeMinutes?: number | null;
  imageItemId?: string | null;
  imageTag?: string | null;
  showMode?: string | null;
  isCompleted?: boolean;
  isAvailableInLibrary?: boolean;
  airDateLabel?: string | null;
  playbackPositionTicks?: number | null;
  isExternal?: boolean;
  externalUrl?: string | null;
  externalPosterUrl?: string | null;
}

const serverIdCache = new Map<string, { id: string; expiresAt: number }>();

export async function fetchJellyfinServerId(endpoints: OnAirEndpoints | string): Promise<string | undefined> {
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const cacheKey = `${ep.serverUrl ?? ''}|${ep.remoteUrl ?? ''}`;
  const cached = serverIdCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.id;

  try {
    const { res } = await fetchFromOnAir(ep, '/System/Info/Public', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return undefined;
    const info = (await res.json()) as { Id?: string };
    const id = typeof info.Id === 'string' ? info.Id.trim() : '';
    if (!id) return undefined;
    serverIdCache.set(cacheKey, { id, expiresAt: Date.now() + 60 * 60_000 });
    return id;
  } catch {
    return undefined;
  }
}

interface RawOnAirDayPlan {
  today?: {
    date?: string;
    items?: RawOnAirItem[];
  };
}

function normalizeDayPart(raw?: string | null): TvTimeOfDay {
  const v = (raw ?? '').toLowerCase();
  if (v === 'morning' || v === 'afternoon' || v === 'evening') return v;
  return 'evening';
}

function buildPosterProxyUrl(itemId?: string | null, tag?: string | null): string | null {
  if (!itemId || !GUID_OR_ID_RE.test(itemId)) return null;
  const qs = new URLSearchParams({ itemId });
  if (tag && TAG_RE.test(tag)) qs.set('tag', tag);
  return `/api/onair/image?${qs.toString()}`;
}

export async function fetchOnAirDay(
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  date: string,
  tzOffsetMinutes = 0,
): Promise<OnAirDayResponse> {
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const qs = new URLSearchParams({
    localDate: date,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const { res } = await fetchFromOnAir(ep, `/OnAir/Plan/Day?${qs.toString()}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Emby-Token': accessToken,
      Authorization: buildAuthHeader(accessToken),
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new OnAirError('On Air session expired. Reconnect Jellyfin in Settings.', 401);
  }
  if (!res.ok) {
    throw new OnAirError(`On Air day plan failed (HTTP ${res.status}).`, res.status);
  }
  const data = (await res.json()) as RawOnAirDayPlan;
  const rawItems = Array.isArray(data.today?.items) ? data.today.items : [];

  const shows: DayTvShowItem[] = [];
  const movies: DayMovieItem[] = [];
  const slotCounts = new Map<string, number>();

  for (const item of rawItems) {
    if ((item.kind ?? '').toLowerCase() === 'episode') {
      const key = item.seriesId || item.itemId || '';
      if (key) slotCounts.set(key, (slotCounts.get(key) ?? 0) + 1);
    }
  }

  for (const item of rawItems) {
    const kind = (item.kind ?? '').toLowerCase();
    const title = (item.title ?? '').trim();
    if (!title) continue;
    const posterItemId = item.imageItemId || item.seriesId || item.itemId;
    const posterUrl = buildPosterProxyUrl(posterItemId, item.imageTag);

    if (kind === 'movie') {
      const id = item.itemId ? `onair:${item.itemId}` : `onair:movie:${title}`;
      const runtimeMin =
        typeof item.runtimeMinutes === 'number' && Number.isFinite(item.runtimeMinutes) && item.runtimeMinutes > 0
          ? Math.round(item.runtimeMinutes)
          : 110;
      const posMs =
        typeof item.playbackPositionTicks === 'number' && item.playbackPositionTicks > 0
          ? Math.floor(item.playbackPositionTicks / 10_000)
          : 0;
      const extUrl = item.externalUrl?.trim() || undefined;
      movies.push({
        id,
        tmdbId: 0,
        title,
        posterPath: null,
        posterUrl: posterUrl || item.externalPosterUrl || null,
        runtimeMin,
        onAirItemId: item.itemId,
        ...(posMs > 0 ? { playbackPositionMs: posMs } : {}),
        ...(item.isExternal ? { isExternal: true } : {}),
        ...(extUrl ? { externalUrl: extUrl } : {}),
      });
    } else if (kind === 'episode') {
      const seriesKey = item.seriesId || item.itemId || title;
      const showId = `onair:${seriesKey}`;
      const playableItemId = (item.episodeId || item.itemId || '').trim() || undefined;
      const runtimeMin =
        typeof item.runtimeMinutes === 'number' && Number.isFinite(item.runtimeMinutes) && item.runtimeMinutes > 0
          ? Math.round(item.runtimeMinutes)
          : 45;
      const posMs =
        typeof item.playbackPositionTicks === 'number' && item.playbackPositionTicks > 0
          ? Math.floor(item.playbackPositionTicks / 10_000)
          : 0;
      const extUrl = item.externalUrl?.trim() || undefined;
      const mode = (item.showMode ?? '').toLowerCase() === 'airing' ? 'airing' : 'library';
      shows.push({
        showId,
        tmdbId: 0,
        name: title,
        posterUrl: posterUrl || item.externalPosterUrl || null,
        runtimeMin,
        mode,
        preferredTimeOfDay: normalizeDayPart(item.dayPart),
        slotCountOnDay: slotCounts.get(seriesKey) ?? 1,
        ...(item.episodeCode ? { episodeCode: item.episodeCode } : {}),
        ...(item.subtitle ? { episodeName: item.subtitle } : {}),
        ...(item.airDateLabel ? { airDate: item.airDateLabel } : {}),
        ...(playableItemId ? { playableItemId } : {}),
        ...(item.seriesId ? { seriesId: item.seriesId } : {}),
        ...(posMs > 0 ? { playbackPositionMs: posMs } : {}),
        ...(item.isExternal ? { isExternal: true } : {}),
        ...(extUrl ? { externalUrl: extUrl } : {}),
      });
    }
  }

  const order: Record<TvTimeOfDay, number> = { morning: 0, afternoon: 1, evening: 2 };
  shows.sort((a, b) => order[a.preferredTimeOfDay ?? 'evening'] - order[b.preferredTimeOfDay ?? 'evening']);

  return {
    date: data.today?.date || date,
    shows,
    movies,
    warnings: [],
  };
}

export async function serveOnAirImage(
  dataDir: string,
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  itemId: string,
  tag?: string | null,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!GUID_OR_ID_RE.test(itemId)) {
    throw new OnAirError('Invalid Jellyfin itemId.', 400);
  }
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const safeTag = tag && TAG_RE.test(tag) ? tag : 'default';
  const cacheIdentity = `${ep.serverUrl || ep.remoteUrl || ''}|${itemId}|${safeTag}`;
  const hash = crypto.createHash('sha1').update(cacheIdentity).digest('hex').slice(0, 20);
  const cacheDir = path.join(dataDir, 'onair-posters');
  const cacheFile = path.join(cacheDir, `${hash}.bin`);
  const metaFile = path.join(cacheDir, `${hash}.ct`);

  try {
    const [buffer, contentType] = await Promise.all([
      fs.readFile(cacheFile),
      fs.readFile(metaFile, 'utf8').catch(() => 'image/jpeg'),
    ]);
    return { buffer, contentType: contentType.trim() || 'image/jpeg' };
  } catch {
    // cache miss
  }

  const qs = new URLSearchParams({ maxWidth: '300', quality: '88' });
  if (tag && TAG_RE.test(tag)) qs.set('tag', tag);

  const { res } = await fetchFromOnAir(
    ep,
    `/Items/${encodeURIComponent(itemId)}/Images/Primary?${qs.toString()}`,
    {
      method: 'GET',
      headers: {
        'X-Emby-Token': accessToken,
        Authorization: buildAuthHeader(accessToken),
      },
    },
  );
  if (!res.ok) {
    throw new OnAirError(`Failed to fetch On Air poster (HTTP ${res.status}).`, res.status);
  }
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const buffer = Buffer.from(await res.arrayBuffer());
  await fs.mkdir(cacheDir, { recursive: true });
  await Promise.all([
    fs.writeFile(cacheFile, buffer),
    fs.writeFile(metaFile, contentType, 'utf8'),
  ]);
  return { buffer, contentType };
}

interface RawOnAirLibraryMovie {
  movieId?: string;
  title?: string;
  name?: string;
  originalTitle?: string | null;
  productionYear?: number | null;
  runtimeMinutes?: number | null;
  imageTag?: string | null;
  isPlayed?: boolean;
  dateCreatedUtc?: string | null;
  inWatchlist?: boolean;
  scheduledDates?: string[];
}

interface RawOnAirScheduledMovie {
  movieId?: string;
  date?: string;
  title?: string;
  productionYear?: number | null;
  runtimeMinutes?: number | null;
  imageTag?: string | null;
  isPlayed?: boolean;
}

interface RawOnAirMoviesPlan {
  todayDate?: string;
  tonight?: RawOnAirScheduledMovie[];
  watchlist?: RawOnAirLibraryMovie[];
}

function normalizeLibraryMovie(raw: RawOnAirLibraryMovie): OnAirMovieItem | null {
  const movieId = (raw.movieId ?? '').trim();
  const title = (raw.title || raw.name || '').trim();
  if (!movieId || !title) return null;
  const runtimeMin =
    typeof raw.runtimeMinutes === 'number' && Number.isFinite(raw.runtimeMinutes) && raw.runtimeMinutes > 0
      ? Math.round(raw.runtimeMinutes)
      : 110;
  const releaseYear =
    typeof raw.productionYear === 'number' && Number.isFinite(raw.productionYear) && raw.productionYear > 1800
      ? String(raw.productionYear)
      : null;
  return {
    movieId,
    title,
    ...(raw.originalTitle ? { originalTitle: raw.originalTitle } : {}),
    releaseYear,
    runtimeMin,
    posterUrl: buildPosterProxyUrl(movieId, raw.imageTag),
    isPlayed: Boolean(raw.isPlayed),
    inWatchlist: Boolean(raw.inWatchlist),
    scheduledDates: Array.isArray(raw.scheduledDates) ? raw.scheduledDates.filter((d): d is string => typeof d === 'string') : [],
    ...(raw.dateCreatedUtc ? { dateCreatedUtc: raw.dateCreatedUtc } : {}),
  };
}

function normalizeScheduledMovie(raw: RawOnAirScheduledMovie, watchlistIds: Set<string>): OnAirMovieItem | null {
  const movieId = (raw.movieId ?? '').trim();
  const title = (raw.title ?? '').trim();
  if (!movieId || !title) return null;
  const runtimeMin =
    typeof raw.runtimeMinutes === 'number' && Number.isFinite(raw.runtimeMinutes) && raw.runtimeMinutes > 0
      ? Math.round(raw.runtimeMinutes)
      : 110;
  const releaseYear =
    typeof raw.productionYear === 'number' && Number.isFinite(raw.productionYear) && raw.productionYear > 1800
      ? String(raw.productionYear)
      : null;
  return {
    movieId,
    title,
    releaseYear,
    runtimeMin,
    posterUrl: buildPosterProxyUrl(movieId, raw.imageTag),
    isPlayed: Boolean(raw.isPlayed),
    inWatchlist: watchlistIds.has(movieId),
    scheduledDates: raw.date ? [raw.date] : [],
  };
}

export async function fetchOnAirMoviesBrowse(
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  date: string,
  tzOffsetMinutes = 0,
): Promise<OnAirMoviesBrowseResponse> {
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const headers = {
    Accept: 'application/json',
    'X-Emby-Token': accessToken,
    Authorization: buildAuthHeader(accessToken),
  };
  const planQs = new URLSearchParams({
    localDate: date,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const recentQs = new URLSearchParams({
    sortBy: 'dateAdded',
    unwatchedOnly: 'true',
    limit: '24',
    excludePlanned: 'false',
    localDate: date,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });

  const [planRes, recentRes] = await Promise.all([
    fetchFromOnAir(ep, `/OnAir/Movies?${planQs.toString()}`, { method: 'GET', headers }),
    fetchFromOnAir(ep, `/OnAir/Library/Movies?${recentQs.toString()}`, { method: 'GET', headers }).catch(() => null),
  ]);

  if (planRes.res.status === 401 || planRes.res.status === 403) {
    throw new OnAirError('On Air session expired. Reconnect Jellyfin in Settings.', 401);
  }
  if (!planRes.res.ok) {
    throw new OnAirError(`On Air movies fetch failed (HTTP ${planRes.res.status}).`, planRes.res.status);
  }
  const planJson = (await planRes.res.json()) as RawOnAirMoviesPlan;
  const watchlist = (Array.isArray(planJson.watchlist) ? planJson.watchlist : [])
    .map(normalizeLibraryMovie)
    .filter((m): m is OnAirMovieItem => m !== null)
    .map((m) => ({ ...m, inWatchlist: true }));
  const watchlistIds = new Set(watchlist.map((m) => m.movieId));
  const scheduledToday = (Array.isArray(planJson.tonight) ? planJson.tonight : [])
    .map((raw) => normalizeScheduledMovie(raw, watchlistIds))
    .filter((m): m is OnAirMovieItem => m !== null);

  let recentlyAdded: OnAirMovieItem[] = [];
  if (recentRes && recentRes.res.ok) {
    const rawRecent = (await recentRes.res.json()) as RawOnAirLibraryMovie[];
    if (Array.isArray(rawRecent)) {
      recentlyAdded = rawRecent
        .map(normalizeLibraryMovie)
        .filter((m): m is OnAirMovieItem => m !== null)
        .map((m) => ({ ...m, inWatchlist: m.inWatchlist || watchlistIds.has(m.movieId) }));
    }
  }

  return {
    date: planJson.todayDate || date,
    watchlist,
    recentlyAdded,
    scheduledToday,
  };
}

export async function searchOnAirMovies(
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  query: string,
  date: string,
  tzOffsetMinutes = 0,
  limit = 24,
): Promise<OnAirMovieItem[]> {
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const qs = new URLSearchParams({
    query: query.trim(),
    limit: String(Math.min(50, Math.max(1, limit))),
    unwatchedOnly: 'false',
    excludePlanned: 'false',
    localDate: date,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const { res } = await fetchFromOnAir(ep, `/OnAir/Library/Movies?${qs.toString()}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Emby-Token': accessToken,
      Authorization: buildAuthHeader(accessToken),
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new OnAirError('On Air session expired. Reconnect Jellyfin in Settings.', 401);
  }
  if (!res.ok) {
    throw new OnAirError(`On Air movie search failed (HTTP ${res.status}).`, res.status);
  }
  const raw = (await res.json()) as RawOnAirLibraryMovie[];
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeLibraryMovie).filter((m): m is OnAirMovieItem => m !== null);
}

export async function setOnAirMovieWatchlist(
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  movieId: string,
  inWatchlist: boolean,
  date: string,
  tzOffsetMinutes = 0,
): Promise<void> {
  if (!GUID_OR_ID_RE.test(movieId)) {
    throw new OnAirError('Invalid Jellyfin movieId.', 400);
  }
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const qs = new URLSearchParams({
    localDate: date,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const { res } = await fetchFromOnAir(
    ep,
    `/OnAir/Movies/Watchlist/${encodeURIComponent(movieId)}?${qs.toString()}`,
    {
      method: inWatchlist ? 'PUT' : 'DELETE',
      headers: {
        Accept: 'application/json',
        'X-Emby-Token': accessToken,
        Authorization: buildAuthHeader(accessToken),
      },
    },
  );
  if (res.status === 401 || res.status === 403) {
    throw new OnAirError('On Air session expired. Reconnect Jellyfin in Settings.', 401);
  }
  if (!res.ok) {
    throw new OnAirError(`On Air watchlist update failed (HTTP ${res.status}).`, res.status);
  }
}

export async function scheduleOnAirMovie(
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  movieId: string,
  targetDate: string,
  localDate: string,
  tzOffsetMinutes = 0,
): Promise<void> {
  if (!GUID_OR_ID_RE.test(movieId)) {
    throw new OnAirError('Invalid Jellyfin movieId.', 400);
  }
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const qs = new URLSearchParams({
    localDate,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const { res } = await fetchFromOnAir(ep, `/OnAir/Movies/Schedule?${qs.toString()}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Emby-Token': accessToken,
      Authorization: buildAuthHeader(accessToken),
    },
    body: JSON.stringify({ movieId, date: targetDate }),
  });
  if (res.status === 401 || res.status === 403) {
    throw new OnAirError('On Air session expired. Reconnect Jellyfin in Settings.', 401);
  }
  if (!res.ok) {
    throw new OnAirError(`On Air movie schedule failed (HTTP ${res.status}).`, res.status);
  }
}

export async function unscheduleOnAirMovie(
  endpoints: OnAirEndpoints | string,
  accessToken: string,
  movieId: string,
  targetDate: string,
  localDate: string,
  tzOffsetMinutes = 0,
): Promise<void> {
  if (!GUID_OR_ID_RE.test(movieId)) {
    throw new OnAirError('Invalid Jellyfin movieId.', 400);
  }
  const ep: OnAirEndpoints = typeof endpoints === 'string' ? { serverUrl: endpoints } : endpoints;
  const qs = new URLSearchParams({
    date: targetDate,
    localDate,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const { res } = await fetchFromOnAir(
    ep,
    `/OnAir/Movies/Schedule/${encodeURIComponent(movieId)}?${qs.toString()}`,
    {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        'X-Emby-Token': accessToken,
        Authorization: buildAuthHeader(accessToken),
      },
    },
  );
  if (res.status === 401 || res.status === 403) {
    throw new OnAirError('On Air session expired. Reconnect Jellyfin in Settings.', 401);
  }
  if (!res.ok) {
    throw new OnAirError(`On Air movie unschedule failed (HTTP ${res.status}).`, res.status);
  }
}
