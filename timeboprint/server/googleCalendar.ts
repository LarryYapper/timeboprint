import {
  addDaysISO,
  clamp,
  MIN_BLOCK,
  normalizeName,
  resolveTimeZone,
  snapMinutes,
  zonedDateTimeToUtcMs,
} from '../shared/date.ts';
import type {
  AllDayEvent,
  BirthdaySummary,
  CalendarDayResponse,
  CalendarTimedEventDTO,
  GoogleCalendarDTO,
  Settings,
  UpcomingBirthday,
} from '../shared/types.ts';
import { GoogleAuthError, googleApiFetch } from './googleAuth.ts';
import type { FileStore } from './store.ts';

const CAL_BASE = 'https://www.googleapis.com/calendar/v3';

interface RawCalendarListItem {
  id?: string;
  summary?: string;
  backgroundColor?: string;
  primary?: boolean;
}

interface RawCalendarListResponse {
  items?: RawCalendarListItem[];
  nextPageToken?: string;
}

interface RawEvent {
  id?: string;
  summary?: string;
  status?: string;
  eventType?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  attendees?: Array<{ self?: boolean; responseStatus?: string }>;
}

interface RawEventsResponse {
  items?: RawEvent[];
  nextPageToken?: string;
}

export async function listGoogleCalendars(store: FileStore): Promise<GoogleCalendarDTO[]> {
  const all: GoogleCalendarDTO[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({ maxResults: '250' });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await googleApiFetch<RawCalendarListResponse>(
      store,
      `${CAL_BASE}/users/me/calendarList?${params.toString()}`,
    );
    for (const c of data.items ?? []) {
      if (c.id && c.summary) {
        all.push({
          id: c.id,
          summary: c.summary,
          ...(c.backgroundColor ? { backgroundColor: c.backgroundColor } : {}),
          ...(c.primary ? { primary: true } : {}),
        });
      }
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return all;
}

async function fetchCalendarEventsWindow(
  store: FileStore,
  calendarId: string,
  timeMinIso: string,
  timeMaxIso: string,
): Promise<RawEvent[]> {
  const items: RawEvent[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      timeMin: timeMinIso,
      timeMax: timeMaxIso,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await googleApiFetch<RawEventsResponse>(
      store,
      `${CAL_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    );
    items.push(...(data.items ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return items;
}

function isIgnoredEvent(e: RawEvent): boolean {
  if (!e.id) return true;
  if (e.status === 'cancelled') return true;
  if (e.eventType === 'workingLocation') return true;
  if (e.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return true;
  return false;
}

function isAllDayOnDate(e: RawEvent, dateISO: string): boolean {
  const startDate = e.start?.date;
  if (!startDate || e.start?.dateTime) return false;
  const endDate = e.end?.date ?? addDaysISO(startDate, 1);
  return startDate <= dateISO && dateISO < endDate;
}

export async function fetchGoogleCalendarDay(
  store: FileStore,
  opts: { date: string; timeZone?: string; settings: Settings },
): Promise<CalendarDayResponse> {
  const tz = resolveTimeZone(opts.timeZone);
  const calendars = await listGoogleCalendars(store);

  const wantBirthdayNorm = normalizeName(opts.settings.birthdayCalendarName || '');
  const birthdayCal =
    (opts.settings.birthdayCalendarId
      ? calendars.find((c) => c.id === opts.settings.birthdayCalendarId)
      : undefined)
    ?? (!opts.settings.birthdayCalendarId && wantBirthdayNorm.length > 0
      ? calendars.find((c) => normalizeName(c.summary) === wantBirthdayNorm)
        ?? calendars.find((c) => normalizeName(c.summary).includes(wantBirthdayNorm))
      : undefined);

  const hiddenSet = new Set(opts.settings.hiddenCalendarIds ?? []);
  const legacyHiddenNorms = new Set(
    (opts.settings.legacyDeselectedCalendarNames ?? []).map(normalizeName).filter(Boolean),
  );

  const enabledCalendars = calendars.filter((cal) => {
    if (birthdayCal && cal.id === birthdayCal.id) return false;
    if (hiddenSet.has(cal.id)) return false;
    if (legacyHiddenNorms.has(normalizeName(cal.summary))) return false;
    return true;
  });

  const dayStartMs = zonedDateTimeToUtcMs(opts.date, 0, tz);
  const dayEndMs = zonedDateTimeToUtcMs(addDaysISO(opts.date, 1), 0, tz);
  const queryTimeMin = new Date(dayStartMs - 86_400_000).toISOString();
  const queryTimeMax = new Date(dayEndMs + 86_400_000).toISOString();

  // Wider window for birthdays: covers Today, Next Week (+1..+7d), and remainder of This Month
  const [yNum, mNum] = opts.date.split('-').map(Number);
  const lastDayOfMonth = new Date(Date.UTC(yNum, mNum, 0)).getUTCDate();
  const endOfMonthISO = `${String(yNum).padStart(4, '0')}-${String(mNum).padStart(2, '0')}-${String(lastDayOfMonth).padStart(2, '0')}`;
  const weekPlusISO = addDaysISO(opts.date, 8);
  const bdayEndISO = endOfMonthISO > weekPlusISO ? addDaysISO(endOfMonthISO, 2) : addDaysISO(weekPlusISO, 1);
  const bdayTimeMax = new Date(zonedDateTimeToUtcMs(bdayEndISO, 0, tz)).toISOString();

  const targets: Array<{ cal: GoogleCalendarDTO; isBirthday: boolean }> = [
    ...(birthdayCal ? [{ cal: birthdayCal, isBirthday: true }] : []),
    ...enabledCalendars.map((cal) => ({ cal, isBirthday: false })),
  ];

  const results = await Promise.allSettled(
    targets.map(async (t) => ({
      ...t,
      events: await fetchCalendarEventsWindow(
        store,
        t.cal.id,
        queryTimeMin,
        t.isBirthday ? bdayTimeMax : queryTimeMax,
      ),
    })),
  );

  const birthdays: string[] = [];
  const nextWeekMap = new Map<string, UpcomingBirthday>();
  const thisMonthMap = new Map<string, UpcomingBirthday>();
  const todaySet = new Set<string>();
  const allDayEvents: AllDayEvent[] = [];
  const timedEvents: CalendarTimedEventDTO[] = [];
  const warnings: string[] = [];

  const dateToDayNum = (iso: string) => {
    const [yy, mm, dd] = iso.split('-').map(Number);
    return Math.floor(Date.UTC(yy, mm - 1, dd) / 86_400_000);
  };
  const sheetDayNum = dateToDayNum(opts.date);
  const sheetMonthPrefix = opts.date.slice(0, 7);

  let rejectedCount = 0;
  let firstAuthError: GoogleAuthError | null = null;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const target = targets[i];
    if (r.status === 'rejected') {
      rejectedCount++;
      if (r.reason instanceof GoogleAuthError && r.reason.status === 401 && !firstAuthError) {
        firstAuthError = r.reason;
      }
      const msg = r.reason instanceof Error ? r.reason.message : 'Unknown error';
      warnings.push(`Could not read calendar "${target.cal.summary}": ${msg}`);
      continue;
    }

    const { cal, isBirthday, events } = r.value;
    for (const e of events) {
      if (isIgnoredEvent(e)) continue;

      if (isBirthday) {
        const summary = e.summary?.trim();
        if (!summary) continue;
        if (isAllDayOnDate(e, opts.date)) {
          if (!todaySet.has(summary)) {
            todaySet.add(summary);
            birthdays.push(summary);
          }
          continue;
        }
        const evDate = e.start?.date;
        if (evDate && /^\d{4}-\d{2}-\d{2}$/.test(evDate)) {
          const delta = dateToDayNum(evDate) - sheetDayNum;
          const key = `${evDate}|${summary}`;
          if (delta >= 1 && delta <= 7) {
            nextWeekMap.set(key, { name: summary, date: evDate });
          } else if (delta >= 8 && evDate.slice(0, 7) === sheetMonthPrefix) {
            thisMonthMap.set(key, { name: summary, date: evDate });
          }
        }
        continue;
      }

      if (isAllDayOnDate(e, opts.date)) {
        const summary = e.summary?.trim();
        if (summary) {
          allDayEvents.push({
            id: `cal:${cal.id}:${e.id}`,
            summary,
            calendarId: cal.id,
            calendarName: cal.summary,
            ...(cal.backgroundColor ? { color: cal.backgroundColor } : {}),
          });
        }
        continue;
      }

      if (!e.start?.dateTime) continue;
      const startMs = Date.parse(e.start.dateTime);
      const endMs = e.end?.dateTime ? Date.parse(e.end.dateTime) : startMs + 30 * 60_000;
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
      if (endMs <= dayStartMs || startMs >= dayEndMs) continue;

      const clippedStartMs = Math.max(startMs, dayStartMs);
      const clippedEndMs = Math.min(endMs, dayEndMs);
      const rawStartMin = Math.round((clippedStartMs - dayStartMs) / 60_000);
      const rawEndMin = Math.round((clippedEndMs - dayStartMs) / 60_000);

      const startMin = clamp(snapMinutes(rawStartMin), 0, 1440 - MIN_BLOCK);
      const endMin = clamp(Math.max(startMin + MIN_BLOCK, snapMinutes(rawEndMin)), startMin + MIN_BLOCK, 1440);

      timedEvents.push({
        id: `cal:${cal.id}:${e.id}`,
        calendarId: cal.id,
        calendarName: cal.summary,
        ...(cal.backgroundColor ? { color: cal.backgroundColor } : {}),
        summary: e.summary?.trim() || '(Busy)',
        startMin,
        endMin,
      });
    }
  }

  if (targets.length > 0 && rejectedCount === targets.length && firstAuthError) {
    throw firstAuthError;
  }

  timedEvents.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.summary.localeCompare(b.summary));

  const sortBday = (a: UpcomingBirthday, b: UpcomingBirthday) =>
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name);
  const upcomingBirthdays: BirthdaySummary = {
    today: birthdays,
    nextWeek: [...nextWeekMap.values()].sort(sortBday),
    thisMonth: [...thisMonthMap.values()].sort(sortBday),
  };

  return {
    date: opts.date,
    birthdays,
    upcomingBirthdays,
    allDayEvents,
    timedEvents,
    warnings,
  };
}
