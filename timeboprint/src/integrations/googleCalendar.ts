// Minimal client-side Google Calendar reader. Uses Google Identity Services (GIS)
// to obtain a read-only OAuth token in the browser, then reads all-day events from
// a named calendar (e.g. the birthdays calendar) for one day.
//
// Setup the user must do once: create an OAuth 2.0 Client ID (type: Web application)
// in Google Cloud Console, enable the Google Calendar API, and add this app's origin
// (e.g. http://localhost:5173) to "Authorized JavaScript origins". Paste the client
// id into Settings → Google.

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const CAL_BASE = 'https://www.googleapis.com/calendar/v3';

// Normalize a calendar name to letters+numbers (lowercased) so emoji/punctuation
// (e.g. "🥳 Přání k narozeninám") don't defeat matching.
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');

interface TokenClient { requestAccessToken: (overrides?: { prompt?: string }) => void; }
interface Gis {
  accounts: {
    oauth2: {
      initTokenClient: (cfg: {
        client_id: string; scope: string;
        callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => void;
      }) => TokenClient;
    };
  };
}
const gis = () => (window as unknown as { google?: Gis }).google;

let gisLoad: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (gis()?.accounts?.oauth2) return Promise.resolve();
  if (gisLoad) return gisLoad;
  gisLoad = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC; s.async = true; s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(s);
  });
  return gisLoad;
}

let cached: { value: string; expiry: number } | null = null;

/** Get a read-only Calendar access token. Cached for its lifetime; the first call
 *  (or one after expiry) opens Google's consent popup, so trigger it from a click. */
export async function getAccessToken(clientId: string): Promise<string> {
  if (cached && cached.expiry > Date.now() + 60_000) return cached.value;
  await loadGis();
  return new Promise<string>((resolve, reject) => {
    const client = gis()!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) { reject(new Error(resp.error || 'Google auth failed.')); return; }
        cached = { value: resp.access_token, expiry: Date.now() + (resp.expires_in ?? 3600) * 1000 };
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken();
  });
}

function addDaysISO(dateISO: string, delta: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
const nextDayISO = (dateISO: string) => addDaysISO(dateISO, 1);

export interface TimedEvent { id: string; summary: string; startMin: number; endMin: number; }

/** Timed (not all-day) events from the user's primary calendar on `dateISO`, as
 *  start/end minutes in local time. A ±1-day query window plus local-date filtering
 *  keeps events correct across the browser timezone. */
export async function fetchTimedEvents(token: string, dateISO: string): Promise<TimedEvent[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const params = new URLSearchParams({
    timeMin: `${addDaysISO(dateISO, -1)}T00:00:00Z`,
    timeMax: `${addDaysISO(dateISO, 1)}T23:59:59Z`,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '100',
  });
  const res = await fetch(`${CAL_BASE}/calendars/primary/events?${params}`, { headers });
  if (!res.ok) throw new Error('Could not read calendar events.');
  const data = (await res.json()) as { items?: { id?: string; summary?: string; start?: { dateTime?: string }; end?: { dateTime?: string } }[] };
  const pad = (n: number) => String(n).padStart(2, '0');
  const out: TimedEvent[] = [];
  for (const e of data.items ?? []) {
    if (!e.start?.dateTime || !e.id) continue; // skip all-day / malformed
    const s = new Date(e.start.dateTime);
    const en = e.end?.dateTime ? new Date(e.end.dateTime) : new Date(s.getTime() + 30 * 60000);
    const localDate = `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}`;
    if (localDate !== dateISO) continue;
    const startMin = s.getHours() * 60 + s.getMinutes();
    let endMin = en.getHours() * 60 + en.getMinutes();
    if (endMin <= startMin) endMin = startMin + 30; // overnight/multi-day guard
    out.push({ id: e.id, summary: e.summary?.trim() || '(busy)', startMin, endMin });
  }
  return out;
}

/** All-day event summaries from the named calendar on `dateISO`. Empty if the
 *  calendar isn't found or has no all-day events that day. */
export async function fetchBirthdays(token: string, calendarName: string, dateISO: string): Promise<string[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const listRes = await fetch(`${CAL_BASE}/users/me/calendarList`, { headers });
  if (!listRes.ok) throw new Error('Could not read Google calendars.');
  const list = (await listRes.json()) as { items?: { id: string; summary: string }[] };
  const want = norm(calendarName);
  const cal = (list.items ?? []).find((c) => {
    const n = norm(c.summary);
    return !!want && (n.includes(want) || want.includes(n));
  });
  if (!cal) return [];

  const params = new URLSearchParams({
    timeMin: `${dateISO}T00:00:00Z`,
    timeMax: `${nextDayISO(dateISO)}T00:00:00Z`,
    singleEvents: 'true',
    maxResults: '50',
  });
  const evRes = await fetch(`${CAL_BASE}/calendars/${encodeURIComponent(cal.id)}/events?${params}`, { headers });
  if (!evRes.ok) throw new Error('Could not read calendar events.');
  const ev = (await evRes.json()) as { items?: { summary?: string; start?: { date?: string; dateTime?: string } }[] };
  return (ev.items ?? [])
    .filter((e) => e.start?.date && !e.start.dateTime) // all-day only
    .map((e) => e.summary?.trim() || '')
    .filter(Boolean);
}
