import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDaysISO, posterUrlForPath, todayISOInZone, zonedParts } from '../shared/date.ts';
import { applyTvActionToDay, buildTvNowState, parseTvNowSecOfDay, type TvBlockActionKind, type TvPlaybackMeta } from '../shared/tvDisplay.ts';
import type { BootstrapResponse, DayDoc, Settings, TvBirthdaysDTO, TvMediaItemDTO } from '../shared/types.ts';
import {
  buildNetworkInfo,
  DISCOVERY_PORT,
  isLanBindHost,
  resolveListenHost,
  startDiscoveryResponder,
  type DiscoveryResponder,
} from './discovery.ts';
import { buildGoogleAuthUrl, exchangeCodeForTokens, GoogleAuthError } from './googleAuth.ts';
import {
  BookError,
  fetchProxiedBookCover,
  saveBookCover,
  searchBooks,
  serveBookCover,
} from './books.ts';
import { fetchGoogleCalendarDay, listGoogleCalendars } from './googleCalendar.ts';
import {
  authenticateOnAir,
  clearOnAirEndpointCache,
  fetchJellyfinServerId,
  fetchOnAirDay,
  fetchOnAirMoviesBrowse,
  normalizeOptionalServerUrl,
  OnAirError,
  scheduleOnAirMovie,
  searchOnAirMovies,
  serveOnAirImage,
  setOnAirMovieWatchlist,
  unscheduleOnAirMovie,
} from './onAir.ts';
import { createFileStore, type FileStore, type LegacyLocalStoragePayload } from './store.ts';
import { checkForAppUpdate, readAppVersion } from './updater.ts';
import {
  fetchTmdbMovieDetails,
  fetchTmdbShowDetails,
  resolveAiringWeeklyInfo,
  resolveTvDay,
  searchTmdbMovies,
  searchTmdbTv,
  serveTmdbPoster,
  TmdbError,
} from './tmdb.ts';
import {
  closeTaskInTodoist,
  createTaskInTodoist,
  deleteTaskInTodoist,
  fetchTodoistUserId,
  syncTodoist,
  TodoistError,
  updateTaskScheduleInTodoist,
} from './todoist.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const CORS_GET_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string>,
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function sendRedirect(res: http.ServerResponse, location: string): void {
  res.writeHead(302, { Location: location });
  res.end();
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

function resolveOrigin(req: http.IncomingMessage): string {
  const host = req.headers.host || 'localhost:5173';
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

async function serveStatic(res: http.ServerResponse, distDir: string, urlPath: string): Promise<boolean> {
  if (!fs.existsSync(distDir)) return false;
  const safePath = path.normalize(urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
  const candidate = path.resolve(distDir, safePath);
  if (!candidate.startsWith(path.resolve(distDir))) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }

  let target = candidate;
  try {
    const stat = await fsp.stat(target);
    if (stat.isDirectory()) target = path.join(target, 'index.html');
  } catch {
    target = path.join(distDir, 'index.html');
  }

  try {
    const data = await fsp.readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export function createAppServer(opts?: {
  dataDir?: string;
  distDir?: string;
  host?: string;
  port?: number;
  discoveryPort?: number;
}): http.Server {
  const dataDir = opts?.dataDir ?? process.env.TIMEBOPRINT_DATA_DIR ?? path.join(APP_ROOT, 'data');
  const distDir = opts?.distDir ?? path.join(APP_ROOT, 'dist');
  const store: FileStore = createFileStore(dataDir);
  const pendingOAuthStates = new Map<string, { redirectUri: string; returnOrigin: string; createdAt: number }>();

  const TV_BIRTHDAY_TTL_MS = 30 * 60_000;
  const TV_MEDIA_TTL_MS = 15 * 60_000;
  const tvBirthdayCache = new Map<string, { data: TvBirthdaysDTO; fetchedAt: number }>();
  const tvMediaCache = new Map<string, { items: TvMediaItemDTO[]; fetchedAt: number }>();
  const tvPlaybackMetaCache = new Map<string, Record<string, TvPlaybackMeta>>();
  let cachedJellyfinServerId: string | undefined;
  const tvWarmInFlight = new Set<string>();
  const tvEventClients = new Set<http.ServerResponse>();

  function cacheOnAirPlaybackMeta(date: string, result: { shows?: Array<{ showId: string; playableItemId?: string; seriesId?: string; playbackPositionMs?: number; isExternal?: boolean; externalUrl?: string }>; movies?: Array<{ onAirItemId?: string; playbackPositionMs?: number; isExternal?: boolean; externalUrl?: string }> }) {
    const map: Record<string, TvPlaybackMeta> = { ...(tvPlaybackMetaCache.get(date) ?? {}) };
    for (const s of result.shows ?? []) {
      const meta: TvPlaybackMeta = {
        playableItemId: s.playableItemId,
        playbackPositionMs: s.playbackPositionMs,
        isExternal: s.isExternal,
        externalUrl: s.externalUrl,
      };
      const rawKey = s.showId.replace(/^onair:/, '');
      if (rawKey) map[rawKey] = meta;
      if (s.seriesId) map[s.seriesId] = meta;
      if (s.playableItemId) map[s.playableItemId] = meta;
    }
    for (const m of result.movies ?? []) {
      if (m.onAirItemId) {
        map[m.onAirItemId] = {
          playableItemId: m.onAirItemId,
          playbackPositionMs: m.playbackPositionMs,
          isExternal: m.isExternal,
          externalUrl: m.externalUrl,
        };
      }
    }
    tvPlaybackMetaCache.set(date, map);
  }

  function broadcastTvEvent(event: 'schedule-changed' | 'app-update', payload: Record<string, unknown> = {}) {
    if (tvEventClients.size === 0) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify({ ...payload, at: Date.now() })}\n\n`;
    for (const client of Array.from(tvEventClients)) {
      try {
        client.write(frame);
      } catch {
        tvEventClients.delete(client);
      }
    }
  }

  function cacheCalendarBirthdays(
    date: string,
    result: { birthdays?: string[]; upcomingBirthdays?: { today?: string[]; nextWeek?: Array<{ name: string; date: string }> } },
  ) {
    const tomorrowISO = addDaysISO(date, 1);
    const today = result.upcomingBirthdays?.today ?? result.birthdays ?? [];
    const tomorrow = (result.upcomingBirthdays?.nextWeek ?? [])
      .filter((b) => b.date === tomorrowISO)
      .map((b) => b.name);
    tvBirthdayCache.set(date, { data: { today, tomorrow }, fetchedAt: Date.now() });
  }

  function cacheTvMedia(date: string, items: TvMediaItemDTO[]) {
    tvMediaCache.set(date, { items, fetchedAt: Date.now() });
  }

  function warmTvExtrasInBackground(date: string, timeZone: string | undefined, settings: Settings) {
    const nowMs = Date.now();
    const bdayEntry = tvBirthdayCache.get(date);
    const mediaEntry = tvMediaCache.get(date);
    const needBday = !bdayEntry || nowMs - bdayEntry.fetchedAt > TV_BIRTHDAY_TTL_MS;
    const needMedia = !mediaEntry || nowMs - mediaEntry.fetchedAt > TV_MEDIA_TTL_MS;
    if (!needBday && !needMedia) return;

    const key = `${date}:${needBday ? 'b' : ''}:${needMedia ? 'm' : ''}`;
    if (tvWarmInFlight.has(key)) return;
    tvWarmInFlight.add(key);

    void (async () => {
      try {
        const secrets = await store.getSecrets();
        if (needBday && secrets.googleRefreshToken && secrets.googleClientId && secrets.googleClientSecret) {
          try {
            const cal = await fetchGoogleCalendarDay(store, { date, timeZone, settings });
            cacheCalendarBirthdays(date, cal);
          } catch {
            // Leave cache untouched on transient network errors; retry after short backoff
            tvBirthdayCache.set(date, {
              data: bdayEntry?.data ?? { today: [], tomorrow: [] },
              fetchedAt: nowMs - TV_BIRTHDAY_TTL_MS + 60_000,
            });
          }
        }
        if (needMedia && (secrets.onAirServerUrl || secrets.onAirRemoteUrl) && secrets.onAirAccessToken) {
          try {
            const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
            const [onAir, serverId] = await Promise.all([
              fetchOnAirDay(ep, secrets.onAirAccessToken, date, new Date().getTimezoneOffset()),
              fetchJellyfinServerId(ep),
            ]);
            if (serverId) cachedJellyfinServerId = serverId;
            cacheOnAirPlaybackMeta(date, onAir);
            const media: TvMediaItemDTO[] = [];
            for (const s of onAir.shows ?? []) {
              if (s.posterUrl) {
                media.push({ id: `tv:${s.showId}`, kind: 'tv', title: s.name, coverUrl: s.posterUrl });
              }
            }
            for (const m of onAir.movies ?? []) {
              const cover = m.posterUrl || posterUrlForPath(m.posterPath);
              if (cover) {
                media.push({ id: `movie:${m.id}`, kind: 'movie', title: m.title, coverUrl: cover });
              }
            }
            cacheTvMedia(date, media);
          } catch {
            tvMediaCache.set(date, {
              items: mediaEntry?.items ?? [],
              fetchedAt: nowMs - TV_MEDIA_TTL_MS + 60_000,
            });
          }
        }
      } finally {
        tvWarmInFlight.delete(key);
      }
    })();
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const baseOrigin = resolveOrigin(req);
    const url = new URL(req.url || '/', baseOrigin);
    const pathname = url.pathname;
    const redirectUri = `${baseOrigin}/api/auth/google/callback`;

    try {
      if (
        method === 'OPTIONS'
        && (
          pathname === '/api/health'
          || pathname === '/api/tv/now'
          || pathname === '/api/tv/events'
          || pathname === '/api/tv/action'
          || pathname === '/api/network/info'
        )
      ) {
        res.writeHead(204, CORS_GET_HEADERS);
        res.end();
        return;
      }

      if (pathname === '/api/health' && method === 'GET') {
        const version = await readAppVersion(APP_ROOT);
        sendJson(
          res,
          200,
          { ok: true, app: 'timeboprint', version },
          { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' },
        );
        return;
      }

      if (pathname === '/api/network/info' && method === 'GET') {
        const addr = server.address();
        const boundPort =
          (addr && typeof addr === 'object' ? addr.port : undefined)
          ?? opts?.port
          ?? (Number(process.env.PORT) || 5173);
        const boundHost =
          (addr && typeof addr === 'object' ? addr.address : undefined)
          ?? opts?.host
          ?? resolveListenHost();
        const info = buildNetworkInfo({
          port: boundPort,
          host: boundHost,
          discoveryPort: opts?.discoveryPort ?? DISCOVERY_PORT,
        });
        sendJson(res, 200, info, { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/tv/now' && method === 'GET') {
        const now = new Date();
        const timeZone = url.searchParams.get('tz') || undefined;
        const dateParam = url.searchParams.get('date');
        const date = dateParam || todayISOInZone(timeZone, now);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          sendJson(
            res,
            400,
            { error: `Invalid date "${date}". Expected YYYY-MM-DD.` },
            { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' },
          );
          return;
        }

        const defaultSecOfDay = timeZone
          ? (() => {
              const p = zonedParts(now, timeZone);
              return p.hour * 3600 + p.minute * 60 + p.second;
            })()
          : now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

        const nowSecOfDay = parseTvNowSecOfDay({
          nowMin: url.searchParams.get('nowMin'),
          nowSec: url.searchParams.get('nowSec'),
          defaultSecOfDay,
        });

        const [doc, settings, secrets] = await Promise.all([
          store.getOrCreateDay(date),
          store.getSettings(),
          store.getSecrets(),
        ]);
        warmTvExtrasInBackground(date, timeZone, settings);
        const onAirConnected = Boolean((secrets.onAirServerUrl || secrets.onAirRemoteUrl) && secrets.onAirAccessToken);
        const payload = buildTvNowState(doc, settings, nowSecOfDay, now.toISOString(), {
          birthdays: tvBirthdayCache.get(date)?.data,
          extraMedia: tvMediaCache.get(date)?.items,
          hasResolvedMedia: tvMediaCache.has(date) || onAirConnected,
          jellyfinBaseUrl: secrets.onAirServerUrl || secrets.onAirRemoteUrl || undefined,
          jellyfinServerId: cachedJellyfinServerId,
          jellyfinUserId: secrets.onAirUserId || undefined,
          playbackMetaByKey: tvPlaybackMetaCache.get(date),
        });
        sendJson(res, 200, payload, { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/tv/action' && method === 'POST') {
        const body = await readJsonBody<{
          action?: TvBlockActionKind;
          date?: string;
          blockId?: string;
          nowMin?: number;
          nowSec?: number;
          delayMin?: number;
          timeZone?: string;
        }>(req);
        const action = body.action;
        const blockId = body.blockId?.trim();
        if (
          !blockId
          || (action !== 'start_early'
            && action !== 'delay'
            && action !== 'complete_todoist'
            && action !== 'complete_and_next')
        ) {
          sendJson(
            res,
            400,
            { error: 'Invalid TV action payload. Expected action and blockId.' },
            { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' },
          );
          return;
        }

        const now = new Date();
        const date = body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : todayISOInZone(body.timeZone, now);
        const defaultSecOfDay = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
        const nowSecOfDay = parseTvNowSecOfDay({
          nowMin: body.nowMin !== undefined ? String(body.nowMin) : null,
          nowSec: body.nowSec !== undefined ? String(body.nowSec) : null,
          defaultSecOfDay,
        });
        const nowMin = Math.floor(nowSecOfDay / 60);

        const [doc, settings, secrets] = await Promise.all([
          store.getOrCreateDay(date),
          store.getSettings(),
          store.getSecrets(),
        ]);

        const result = applyTvActionToDay(doc, {
          action,
          blockId,
          nowMin,
          delayMin: body.delayMin,
        });

        if (!result.updatedBlock) {
          sendJson(
            res,
            404,
            { error: `Block "${blockId}" not found on ${date}.` },
            { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' },
          );
          return;
        }

        // Sync Todoist if applicable (best-effort for schedule move; fail-fast on close if token present)
        if (secrets.todoistToken && result.updatedBlock.sourceId) {
          if (result.todoistAction === 'close') {
            await closeTaskInTodoist(secrets.todoistToken, result.updatedBlock.sourceId);
          } else if (result.todoistAction === 'schedule') {
            try {
              await updateTaskScheduleInTodoist(secrets.todoistToken, result.updatedBlock.sourceId, {
                action: 'schedule',
                date,
                startMin: result.updatedBlock.startMin,
                durationMin: Math.max(1, Math.round(result.updatedBlock.endMin - result.updatedBlock.startMin)),
                isRecurring: result.updatedBlock.isRecurring,
                timeZone: body.timeZone,
              });
            } catch {
              // Keep local schedule update even if Todoist is momentarily unreachable
            }
          }
        }

        const saved = await store.saveDay(result.doc);
        broadcastTvEvent('schedule-changed', { date, reason: `tv-${action}` });

        const onAirConnected = Boolean((secrets.onAirServerUrl || secrets.onAirRemoteUrl) && secrets.onAirAccessToken);
        const payload = buildTvNowState(saved, settings, nowSecOfDay, now.toISOString(), {
          birthdays: tvBirthdayCache.get(date)?.data,
          extraMedia: tvMediaCache.get(date)?.items,
          hasResolvedMedia: tvMediaCache.has(date) || onAirConnected,
          jellyfinBaseUrl: secrets.onAirServerUrl || secrets.onAirRemoteUrl || undefined,
          jellyfinServerId: cachedJellyfinServerId,
          jellyfinUserId: secrets.onAirUserId || undefined,
          playbackMetaByKey: tvPlaybackMetaCache.get(date),
        });
        sendJson(res, 200, payload, { ...CORS_GET_HEADERS, 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/tv/events' && method === 'GET') {
        res.writeHead(200, {
          ...CORS_GET_HEADERS,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`);
        tvEventClients.add(res);

        const heartbeat = setInterval(() => {
          try {
            res.write(': keepalive\n\n');
          } catch {
            clearInterval(heartbeat);
            tvEventClients.delete(res);
          }
        }, 25_000);
        heartbeat.unref?.();

        const cleanup = () => {
          clearInterval(heartbeat);
          tvEventClients.delete(res);
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        return;
      }

      if (pathname === '/api/app/update-check' && method === 'GET') {
        const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';
        const currentVersion = await readAppVersion(APP_ROOT);
        const result = await checkForAppUpdate(currentVersion, { force });
        if (result.updateAvailable) {
          broadcastTvEvent('app-update', { version: result.latestVersion });
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/bootstrap' && method === 'GET') {
        const date = url.searchParams.get('date') || todayISOInZone();
        const [settings, secretsStatus, day] = await Promise.all([
          store.getSettings(),
          store.getSecretsStatus(redirectUri),
          store.getOrCreateDay(date),
        ]);
        const body: BootstrapResponse = { settings, secretsStatus, day };
        sendJson(res, 200, body);
        return;
      }

      const dayMatch = pathname.match(/^\/api\/day\/(\d{4}-\d{2}-\d{2})$/);
      if (dayMatch) {
        const date = dayMatch[1];
        if (method === 'GET') {
          const doc = await store.getOrCreateDay(date);
          sendJson(res, 200, doc);
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody<DayDoc>(req);
          const saved = await store.saveDay({ ...body, date });
          broadcastTvEvent('schedule-changed', { date, reason: 'day-saved' });
          sendJson(res, 200, saved);
          return;
        }
      }

      if (pathname === '/api/settings' && method === 'PUT') {
        const patch = await readJsonBody<Partial<Settings>>(req);
        const saved = await store.saveSettings(patch);
        broadcastTvEvent('schedule-changed', { reason: 'settings-saved' });
        sendJson(res, 200, saved);
        return;
      }

      if (pathname === '/api/secrets' && method === 'PUT') {
        const body = await readJsonBody<{
          todoistToken?: string;
          googleClientId?: string;
          googleClientSecret?: string;
          tmdbApiKey?: string;
        }>(req);
        const current = await store.getSecrets();
        const patch: Record<string, string | number | undefined> = {};

        if (body.tmdbApiKey !== undefined) {
          patch.tmdbApiKey = body.tmdbApiKey.trim();
        }

        if (body.todoistToken !== undefined) {
          const trimmed = body.todoistToken.trim();
          patch.todoistToken = trimmed;
          if (!trimmed) {
            patch.detectedTodoistUserId = '';
          } else if (trimmed !== current.todoistToken || !current.detectedTodoistUserId) {
            const uid = await fetchTodoistUserId(trimmed);
            patch.detectedTodoistUserId = uid ?? '';
          }
        }
        if (body.googleClientId !== undefined) {
          const trimmed = body.googleClientId.trim();
          patch.googleClientId = trimmed;
          if (trimmed !== (current.googleClientId ?? '')) {
            patch.googleRefreshToken = '';
            patch.googleAccessToken = '';
            patch.googleTokenExpiry = undefined;
          }
        }
        if (body.googleClientSecret !== undefined) {
          const trimmed = body.googleClientSecret.trim();
          patch.googleClientSecret = trimmed;
          if (trimmed !== (current.googleClientSecret ?? '')) {
            patch.googleRefreshToken = '';
            patch.googleAccessToken = '';
            patch.googleTokenExpiry = undefined;
          }
        }

        await store.saveSecrets(patch);
        sendJson(res, 200, await store.getSecretsStatus(redirectUri));
        return;
      }

      if (pathname === '/api/auth/google/start' && method === 'GET') {
        const secrets = await store.getSecrets();
        if (!secrets.googleClientId || !secrets.googleClientSecret) {
          sendRedirect(res, `${baseOrigin}/?google_error=${encodeURIComponent('Save Google OAuth Client ID and Secret in Settings first.')}`);
          return;
        }
        const state = crypto.randomBytes(16).toString('hex');
        pendingOAuthStates.set(state, { redirectUri, returnOrigin: baseOrigin, createdAt: Date.now() });
        // Prune stale states older than 15 minutes
        for (const [k, v] of pendingOAuthStates.entries()) {
          if (Date.now() - v.createdAt > 15 * 60_000) pendingOAuthStates.delete(k);
        }
        const authUrl = buildGoogleAuthUrl({
          clientId: secrets.googleClientId,
          redirectUri,
          state,
        });
        sendRedirect(res, authUrl);
        return;
      }

      if (pathname === '/api/auth/google/callback' && method === 'GET') {
        const errorParam = url.searchParams.get('error');
        const state = url.searchParams.get('state') || '';
        const code = url.searchParams.get('code');
        const pending = pendingOAuthStates.get(state);
        if (pending) pendingOAuthStates.delete(state);
        const returnOrigin = pending?.returnOrigin ?? baseOrigin;

        if (errorParam) {
          sendRedirect(res, `${returnOrigin}/?google_error=${encodeURIComponent(`Google auth cancelled: ${errorParam}`)}`);
          return;
        }
        if (!pending || !code) {
          sendRedirect(res, `${returnOrigin}/?google_error=${encodeURIComponent('Invalid or expired Google OAuth callback state.')}`);
          return;
        }
        const secrets = await store.getSecrets();
        if (!secrets.googleClientId || !secrets.googleClientSecret) {
          sendRedirect(res, `${returnOrigin}/?google_error=${encodeURIComponent('Google OAuth credentials missing.')}`);
          return;
        }
        try {
          await exchangeCodeForTokens({
            code,
            clientId: secrets.googleClientId,
            clientSecret: secrets.googleClientSecret,
            redirectUri: pending.redirectUri,
            store,
          });
          sendRedirect(res, `${returnOrigin}/?google=connected`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Google token exchange failed.';
          sendRedirect(res, `${returnOrigin}/?google_error=${encodeURIComponent(msg)}`);
        }
        return;
      }

      if (pathname === '/api/auth/google/disconnect' && method === 'POST') {
        await store.saveSecrets({
          googleRefreshToken: '',
          googleAccessToken: '',
          googleTokenExpiry: undefined,
        });
        sendJson(res, 200, await store.getSecretsStatus(redirectUri));
        return;
      }

      if (pathname === '/api/calendar/calendars' && method === 'GET') {
        const calendars = await listGoogleCalendars(store);
        sendJson(res, 200, { calendars });
        return;
      }

      if (pathname === '/api/calendar/day' && method === 'GET') {
        const date = url.searchParams.get('date') || todayISOInZone();
        const timeZone = url.searchParams.get('tz') || undefined;
        const settings = await store.getSettings();
        const result = await fetchGoogleCalendarDay(store, { date, timeZone, settings });
        cacheCalendarBirthdays(date, result);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/todoist/sync' && method === 'GET') {
        const secrets = await store.getSecrets();
        if (!secrets.todoistToken) {
          sendJson(res, 400, { error: 'Todoist API token is not configured.' });
          return;
        }
        const timeZone = url.searchParams.get('tz') || undefined;
        const settings = await store.getSettings();
        const result = await syncTodoist(secrets.todoistToken, {
          timeZone,
          settings,
          cachedUserId: secrets.detectedTodoistUserId,
        });
        if (result.detectedUserId && result.detectedUserId !== secrets.detectedTodoistUserId) {
          await store.saveSecrets({ detectedTodoistUserId: result.detectedUserId });
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/todoist/tasks' && method === 'POST') {
        const secrets = await store.getSecrets();
        if (!secrets.todoistToken) {
          sendJson(res, 400, { error: 'Todoist API token is not configured.' });
          return;
        }
        const body = await readJsonBody<{
          content: string;
          projectId?: string;
          priority?: 1 | 2 | 3 | 4;
          date: string;
          startMin: number;
          durationMin: number;
          timeZone?: string;
        }>(req);
        const task = await createTaskInTodoist(secrets.todoistToken, body);
        sendJson(res, 200, { task });
        return;
      }

      const scheduleMatch = pathname.match(/^\/api\/todoist\/tasks\/([^/]+)\/schedule$/);
      if (scheduleMatch && method === 'POST') {
        const secrets = await store.getSecrets();
        if (!secrets.todoistToken) {
          sendJson(res, 400, { error: 'Todoist API token is not configured.' });
          return;
        }
        const taskId = decodeURIComponent(scheduleMatch[1]);
        const body = await readJsonBody<{
          action: 'schedule' | 'unschedule' | 'defer' | 'clear_due';
          date?: string;
          startMin?: number;
          durationMin?: number;
          isRecurring?: boolean;
          timeZone?: string;
        }>(req);
        const result = await updateTaskScheduleInTodoist(secrets.todoistToken, taskId, body);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      const closeMatch = pathname.match(/^\/api\/todoist\/tasks\/([^/]+)\/close$/);
      if (closeMatch && method === 'POST') {
        const secrets = await store.getSecrets();
        if (!secrets.todoistToken) {
          sendJson(res, 400, { error: 'Todoist API token is not configured.' });
          return;
        }
        const taskId = decodeURIComponent(closeMatch[1]);
        await closeTaskInTodoist(secrets.todoistToken, taskId);
        sendJson(res, 200, { ok: true });
        return;
      }

      const deleteMatch = pathname.match(/^\/api\/todoist\/tasks\/([^/]+)$/);
      if (deleteMatch && method === 'DELETE') {
        const secrets = await store.getSecrets();
        if (!secrets.todoistToken) {
          sendJson(res, 400, { error: 'Todoist API token is not configured.' });
          return;
        }
        const taskId = decodeURIComponent(deleteMatch[1]);
        await deleteTaskInTodoist(secrets.todoistToken, taskId);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/tmdb/movie/search' && method === 'GET') {
        const secrets = await store.getSecrets();
        if (!secrets.tmdbApiKey) {
          sendJson(res, 400, { error: 'TMDB API key is not configured.' });
          return;
        }
        const query = url.searchParams.get('q') || '';
        const lang = url.searchParams.get('lang') || undefined;
        const results = await searchTmdbMovies(secrets.tmdbApiKey, query, lang);
        sendJson(res, 200, { results });
        return;
      }

      const tmdbMovieMatch = pathname.match(/^\/api\/tmdb\/movie\/(\d+)$/);
      if (tmdbMovieMatch && method === 'GET') {
        const secrets = await store.getSecrets();
        if (!secrets.tmdbApiKey) {
          sendJson(res, 400, { error: 'TMDB API key is not configured.' });
          return;
        }
        const tmdbId = Number(tmdbMovieMatch[1]);
        const lang = url.searchParams.get('lang') || undefined;
        const movie = await fetchTmdbMovieDetails(secrets.tmdbApiKey, tmdbId, lang);
        sendJson(res, 200, { movie });
        return;
      }

      if (pathname === '/api/tmdb/search' && method === 'GET') {
        const secrets = await store.getSecrets();
        if (!secrets.tmdbApiKey) {
          sendJson(res, 400, { error: 'TMDB API key is not configured.' });
          return;
        }
        const query = url.searchParams.get('q') || '';
        const lang = url.searchParams.get('lang') || undefined;
        const results = await searchTmdbTv(secrets.tmdbApiKey, query, lang);
        sendJson(res, 200, { results });
        return;
      }

      const tmdbShowMatch = pathname.match(/^\/api\/tmdb\/show\/(\d+)$/);
      if (tmdbShowMatch && method === 'GET') {
        const secrets = await store.getSecrets();
        if (!secrets.tmdbApiKey) {
          sendJson(res, 400, { error: 'TMDB API key is not configured.' });
          return;
        }
        const tmdbId = Number(tmdbShowMatch[1]);
        const lang = url.searchParams.get('lang') || undefined;
        const show = await fetchTmdbShowDetails(secrets.tmdbApiKey, tmdbId, lang);
        sendJson(res, 200, { show });
        return;
      }

      if (pathname === '/api/tv/day' && method === 'GET') {
        const date = url.searchParams.get('date') || todayISOInZone();
        const [settings, secrets] = await Promise.all([store.getSettings(), store.getSecrets()]);
        const result = await resolveTvDay(
          secrets.tmdbApiKey,
          date,
          settings.tvShows ?? [],
          settings.tvTitleLanguage ?? 'en',
        );
        cacheTvMedia(
          date,
          result.items
            .filter((s) => Boolean(s.posterUrl))
            .map((s) => ({ id: `tv:${s.showId}`, kind: 'tv' as const, title: s.name, coverUrl: s.posterUrl! })),
        );
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/tv/weekly' && method === 'GET') {
        const date = url.searchParams.get('date') || todayISOInZone();
        const [settings, secrets] = await Promise.all([store.getSettings(), store.getSecrets()]);
        const result = await resolveAiringWeeklyInfo(
          secrets.tmdbApiKey,
          settings.tvShows ?? [],
          date,
        );
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/tmdb/poster' && method === 'GET') {
        const rawPath = url.searchParams.get('path') || '';
        const { buffer, contentType } = await serveTmdbPoster(dataDir, rawPath);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=604800',
        });
        res.end(buffer);
        return;
      }

      if (pathname === '/api/onair/connect' && method === 'POST') {
        const body = await readJsonBody<{
          serverUrl?: string;
          remoteUrl?: string;
          username?: string;
          password?: string;
          accessToken?: string;
        }>(req);
        const auth = await authenticateOnAir({
          serverUrl: body.serverUrl,
          remoteUrl: body.remoteUrl,
          username: body.username,
          password: body.password,
          accessToken: body.accessToken,
        });
        await store.saveSecrets({
          onAirServerUrl: auth.serverUrl,
          onAirRemoteUrl: auth.remoteUrl,
          onAirAccessToken: auth.accessToken,
          onAirUserId: auth.userId,
          onAirUsername: auth.username,
        });
        sendJson(res, 200, {
          secretsStatus: await store.getSecretsStatus(redirectUri),
          pluginVersion: auth.pluginVersion,
          activeKind: auth.activeKind,
        });
        return;
      }

      if (pathname === '/api/onair/urls' && method === 'PUT') {
        const body = await readJsonBody<{ serverUrl?: string; remoteUrl?: string }>(req);
        const serverUrl = normalizeOptionalServerUrl(body.serverUrl);
        const remoteUrl = normalizeOptionalServerUrl(body.remoteUrl);
        if (!serverUrl && !remoteUrl) {
          sendJson(res, 400, { error: 'Provide at least a local or remote Jellyfin server URL.' });
          return;
        }
        clearOnAirEndpointCache();
        await store.saveSecrets({
          onAirServerUrl: serverUrl,
          onAirRemoteUrl: remoteUrl,
        });
        sendJson(res, 200, await store.getSecretsStatus(redirectUri));
        return;
      }

      if (pathname === '/api/onair/disconnect' && method === 'POST') {
        clearOnAirEndpointCache();
        await store.saveSecrets({
          onAirServerUrl: '',
          onAirRemoteUrl: '',
          onAirAccessToken: '',
          onAirUserId: '',
          onAirUsername: '',
        });
        sendJson(res, 200, await store.getSecretsStatus(redirectUri));
        return;
      }

      if (pathname === '/api/onair/day' && method === 'GET') {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const date = url.searchParams.get('date') || todayISOInZone();
        const tzRaw = Number(url.searchParams.get('tzOffset'));
        const tzOffset = Number.isFinite(tzRaw) ? tzRaw : 0;
        const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
        const [result, serverId] = await Promise.all([
          fetchOnAirDay(ep, secrets.onAirAccessToken, date, tzOffset),
          cachedJellyfinServerId ? Promise.resolve(cachedJellyfinServerId) : fetchJellyfinServerId(ep),
        ]);
        if (serverId) cachedJellyfinServerId = serverId;
        cacheOnAirPlaybackMeta(date, result);
        const media: TvMediaItemDTO[] = [];
        for (const s of result.shows ?? []) {
          if (s.posterUrl) {
            media.push({ id: `tv:${s.showId}`, kind: 'tv', title: s.name, coverUrl: s.posterUrl });
          }
        }
        for (const m of result.movies ?? []) {
          const cover = m.posterUrl || posterUrlForPath(m.posterPath);
          if (cover) {
            media.push({ id: `movie:${m.id}`, kind: 'movie', title: m.title, coverUrl: cover });
          }
        }
        cacheTvMedia(date, media);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/onair/image' && method === 'GET') {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const itemId = url.searchParams.get('itemId') || '';
        const tag = url.searchParams.get('tag');
        const { buffer, contentType } = await serveOnAirImage(
          dataDir,
          { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl },
          secrets.onAirAccessToken,
          itemId,
          tag,
        );
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=604800',
        });
        res.end(buffer);
        return;
      }

      if (pathname === '/api/onair/movies' && method === 'GET') {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const date = url.searchParams.get('date') || todayISOInZone();
        const tzRaw = Number(url.searchParams.get('tzOffset'));
        const tzOffset = Number.isFinite(tzRaw) ? tzRaw : 0;
        const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
        const result = await fetchOnAirMoviesBrowse(ep, secrets.onAirAccessToken, date, tzOffset);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/onair/movies/search' && method === 'GET') {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const q = url.searchParams.get('q') || '';
        const date = url.searchParams.get('date') || todayISOInZone();
        const tzRaw = Number(url.searchParams.get('tzOffset'));
        const tzOffset = Number.isFinite(tzRaw) ? tzRaw : 0;
        const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
        const results = await searchOnAirMovies(ep, secrets.onAirAccessToken, q, date, tzOffset);
        sendJson(res, 200, { results });
        return;
      }

      const onAirWatchlistMatch = pathname.match(/^\/api\/onair\/movies\/watchlist\/([^/]+)$/);
      if (onAirWatchlistMatch && (method === 'PUT' || method === 'DELETE')) {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const movieId = decodeURIComponent(onAirWatchlistMatch[1]);
        const date = url.searchParams.get('date') || todayISOInZone();
        const tzRaw = Number(url.searchParams.get('tzOffset'));
        const tzOffset = Number.isFinite(tzRaw) ? tzRaw : 0;
        const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
        await setOnAirMovieWatchlist(ep, secrets.onAirAccessToken, movieId, method === 'PUT', date, tzOffset);
        sendJson(res, 200, { ok: true, movieId, inWatchlist: method === 'PUT' });
        return;
      }

      if (pathname === '/api/onair/movies/schedule' && method === 'PUT') {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const body = await readJsonBody<{ movieId?: string; date?: string; tzOffset?: number }>(req);
        const movieId = (body.movieId ?? '').trim();
        const targetDate = (body.date ?? '').trim() || todayISOInZone();
        const localDate = todayISOInZone();
        const tzOffset = typeof body.tzOffset === 'number' && Number.isFinite(body.tzOffset) ? body.tzOffset : 0;
        const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
        await scheduleOnAirMovie(ep, secrets.onAirAccessToken, movieId, targetDate, localDate, tzOffset);
        sendJson(res, 200, { ok: true, movieId, date: targetDate });
        return;
      }

      const onAirUnschedMatch = pathname.match(/^\/api\/onair\/movies\/schedule\/([^/]+)$/);
      if (onAirUnschedMatch && method === 'DELETE') {
        const secrets = await store.getSecrets();
        if ((!secrets.onAirServerUrl && !secrets.onAirRemoteUrl) || !secrets.onAirAccessToken) {
          sendJson(res, 400, { error: 'On Air for Jellyfin is not connected.' });
          return;
        }
        const movieId = decodeURIComponent(onAirUnschedMatch[1]);
        const targetDate = url.searchParams.get('date') || todayISOInZone();
        const localDate = todayISOInZone();
        const tzRaw = Number(url.searchParams.get('tzOffset'));
        const tzOffset = Number.isFinite(tzRaw) ? tzRaw : 0;
        const ep = { serverUrl: secrets.onAirServerUrl, remoteUrl: secrets.onAirRemoteUrl };
        await unscheduleOnAirMovie(ep, secrets.onAirAccessToken, movieId, targetDate, localDate, tzOffset);
        sendJson(res, 200, { ok: true, movieId, date: targetDate });
        return;
      }

      if (pathname === '/api/books/search' && method === 'GET') {
        const query = url.searchParams.get('q') || '';
        const results = await searchBooks(query);
        sendJson(res, 200, { results });
        return;
      }

      if (pathname === '/api/books/proxy-cover' && method === 'GET') {
        const rawUrl = url.searchParams.get('url') || '';
        const { buffer, contentType } = await fetchProxiedBookCover(rawUrl);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(buffer);
        return;
      }

      if (pathname === '/api/books/cover' && method === 'POST') {
        const body = await readJsonBody<{ sourceUrl?: string; dataUrl?: string }>(req);
        const saved = await saveBookCover(dataDir, body);
        sendJson(res, 200, saved);
        return;
      }

      const bookCoverMatch = pathname.match(/^\/api\/books\/cover\/([^/]+)$/);
      if (bookCoverMatch && method === 'GET') {
        const filename = decodeURIComponent(bookCoverMatch[1]);
        const { buffer, contentType } = await serveBookCover(dataDir, filename);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=604800',
        });
        res.end(buffer);
        return;
      }

      if (pathname === '/api/skeleton/roll-forward' && method === 'POST') {
        const body = await readJsonBody<{ fromDate?: string }>(req);
        const fromDate = body.fromDate || todayISOInZone();
        const result = await store.rollForwardSkeleton(fromDate);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/backup/export' && method === 'GET') {
        const backup = await store.exportBackup();
        sendJson(res, 200, backup);
        return;
      }

      if (pathname === '/api/backup/import' && method === 'POST') {
        const payload = await readJsonBody<unknown>(req);
        const result = await store.importBackup(payload);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/migrate-legacy' && method === 'POST') {
        const payload = await readJsonBody<LegacyLocalStoragePayload>(req);
        const result = await store.importLegacyLocalStorage(payload);
        const [settings, secretsStatus] = await Promise.all([
          store.getSettings(),
          store.getSecretsStatus(redirectUri),
        ]);
        sendJson(res, 200, { ...result, settings, secretsStatus });
        return;
      }

      if (!pathname.startsWith('/api/') && method === 'GET') {
        const served = await serveStatic(res, distDir, pathname);
        if (served) return;
      }

      sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
    } catch (err) {
      if (
        err instanceof GoogleAuthError
        || err instanceof TodoistError
        || err instanceof TmdbError
        || err instanceof BookError
        || err instanceof OnAirError
      ) {
        sendJson(res, err.status || 400, { error: err.message });
        return;
      }
      const message = err instanceof Error ? err.message : 'Internal server error';
      sendJson(res, 500, { error: message });
    }
  });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const distDir = path.join(APP_ROOT, 'dist');
  const defaultPort = fs.existsSync(distDir) ? 5173 : 3001;
  const port = Number(process.env.PORT) || defaultPort;
  const host = resolveListenHost(process.env);
  const discoveryPort = Number(process.env.TIMEBOPRINT_DISCOVERY_PORT) || DISCOVERY_PORT;
  const server = createAppServer({ distDir, host, port, discoveryPort });
  let discovery: DiscoveryResponder | null = null;

  server.on('close', () => {
    if (discovery) {
      void discovery.close();
      discovery = null;
    }
  });

  const shutdown = () => {
    const activeDiscovery = discovery;
    discovery = null;
    if (activeDiscovery) {
      void activeDiscovery.close();
    }
    server.close(() => {
      process.exit(0);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  server.listen(port, host, async () => {
    const addr = server.address();
    const boundPort = addr && typeof addr === 'object' ? addr.port : port;
    const boundHost = addr && typeof addr === 'object' ? addr.address : host;
    console.log(`TimeboPrint companion server listening on http://${boundHost}:${boundPort}`);
    if (isLanBindHost(boundHost)) {
      const version = await readAppVersion(APP_ROOT);
      discovery = startDiscoveryResponder({
        httpPort: boundPort,
        version,
        discoveryPort,
      });
    }
  });
}
