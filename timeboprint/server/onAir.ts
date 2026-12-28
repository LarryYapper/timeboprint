import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DayMovieItem, DayTvShowItem, OnAirDayResponse, TvTimeOfDay } from '../shared/types.ts';

const REQUEST_TIMEOUT_MS = 12_000;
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

function buildAuthHeader(token?: string): string {
  const base = 'MediaBrowser Client="TimeboPrint", Device="TimeboPrint", DeviceId="timeboprint-companion", Version="1.0.0"';
  return token ? `${base}, Token="${token}"` : base;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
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

export interface OnAirAuthResult {
  serverUrl: string;
  accessToken: string;
  userId: string;
  username: string;
  pluginVersion: string | null;
}

export async function authenticateOnAir(input: {
  serverUrl: string;
  username?: string;
  password?: string;
  accessToken?: string;
}): Promise<OnAirAuthResult> {
  const serverUrl = normalizeServerUrl(input.serverUrl);
  let accessToken = input.accessToken?.trim() ?? '';
  let userId = '';
  let username = input.username?.trim() ?? '';

  if (!accessToken) {
    if (!username) {
      throw new OnAirError('Jellyfin username or access token is required.', 400);
    }
    const authRes = await fetchWithTimeout(`${serverUrl}/Users/AuthenticateByName`, {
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
  const statusRes = await fetchWithTimeout(`${serverUrl}/OnAir/Status`, {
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
  serverUrl: string,
  accessToken: string,
  date: string,
  tzOffsetMinutes = 0,
): Promise<OnAirDayResponse> {
  const base = normalizeServerUrl(serverUrl);
  const qs = new URLSearchParams({
    localDate: date,
    tzOffsetMinutes: String(Math.round(tzOffsetMinutes)),
  });
  const res = await fetchWithTimeout(`${base}/OnAir/Plan/Day?${qs.toString()}`, {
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
      movies.push({
        id,
        tmdbId: 0,
        title,
        posterPath: null,
        posterUrl,
        runtimeMin,
        onAirItemId: item.itemId,
      });
    } else if (kind === 'episode') {
      const seriesKey = item.seriesId || item.itemId || title;
      const showId = `onair:${seriesKey}`;
      const runtimeMin =
        typeof item.runtimeMinutes === 'number' && Number.isFinite(item.runtimeMinutes) && item.runtimeMinutes > 0
          ? Math.round(item.runtimeMinutes)
          : 45;
      const mode = (item.showMode ?? '').toLowerCase() === 'airing' ? 'airing' : 'library';
      shows.push({
        showId,
        tmdbId: 0,
        name: title,
        posterUrl,
        runtimeMin,
        mode,
        preferredTimeOfDay: normalizeDayPart(item.dayPart),
        slotCountOnDay: slotCounts.get(seriesKey) ?? 1,
        ...(item.episodeCode ? { episodeCode: item.episodeCode } : {}),
        ...(item.subtitle ? { episodeName: item.subtitle } : {}),
        ...(item.airDateLabel ? { airDate: item.airDateLabel } : {}),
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
  serverUrl: string,
  accessToken: string,
  itemId: string,
  tag?: string | null,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!GUID_OR_ID_RE.test(itemId)) {
    throw new OnAirError('Invalid Jellyfin itemId.', 400);
  }
  const safeTag = tag && TAG_RE.test(tag) ? tag : 'default';
  const hash = crypto.createHash('sha1').update(`${serverUrl}|${itemId}|${safeTag}`).digest('hex').slice(0, 20);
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

  const base = normalizeServerUrl(serverUrl);
  const qs = new URLSearchParams({ maxWidth: '300', quality: '88' });
  if (tag && TAG_RE.test(tag)) qs.set('tag', tag);

  const res = await fetchWithTimeout(`${base}/Items/${encodeURIComponent(itemId)}/Images/Primary?${qs.toString()}`, {
    method: 'GET',
    headers: {
      'X-Emby-Token': accessToken,
      Authorization: buildAuthHeader(accessToken),
    },
  });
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
