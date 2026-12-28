/** Grid snap step: half of a 15-minute quarter, so two blocks fit in one quarter cell. */
export const SNAP = 7.5; // minutes
/** Shortest block the grid allows (one half-quarter). */
export const MIN_BLOCK = SNAP;

export function snapMinutes(min: number, step = SNAP): number {
  return Math.round(min / step) * step;
}

/** Todoist and RFC3339 timestamps only carry whole minutes. */
export function toWholeMinutes(min: number): number {
  return Math.round(min);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateISO: string;
  minutesFromMidnight: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dtfCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dtfCache.set(timeZone, fmt);
  }
  return fmt;
}

export function resolveTimeZone(timeZone?: string): string {
  if (timeZone) {
    try {
      getFormatter(timeZone);
      return timeZone;
    } catch {
      // Fall back to system timezone if invalid.
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function zonedParts(instant: Date, timeZone?: string): ZonedParts {
  const tz = resolveTimeZone(timeZone);
  const parts = getFormatter(tz).formatToParts(instant);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dateISO = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateISO,
    minutesFromMidnight: hour * 60 + minute,
  };
}

export function todayISOInZone(timeZone?: string, now = new Date()): string {
  if (!timeZone) {
    const yy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }
  return zonedParts(now, timeZone).dateISO;
}

export function addDaysISO(dateISO: string, delta: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function zonedDateTimeToUtcMs(dateISO: string, minutesFromMidnight: number, timeZone?: string): number {
  const tz = resolveTimeZone(timeZone);
  const dayOffset = Math.floor(minutesFromMidnight / 1440);
  const remMin = ((minutesFromMidnight % 1440) + 1440) % 1440;
  const targetDate = dayOffset === 0 ? dateISO : addDaysISO(dateISO, dayOffset);
  const [year, month, day] = targetDate.split('-').map(Number);
  const hour = Math.floor(remMin / 60);
  const minute = remMin % 60;

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  let utcMs = targetAsUtc;

  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(utcMs), tz);
    const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = targetAsUtc - actualAsUtc;
    if (diff === 0) break;
    utcMs += diff;
  }
  return utcMs;
}

export function toRfc3339InZone(dateISO: string, rawMinutesFromMidnight: number, timeZone?: string): string {
  const minutesFromMidnight = toWholeMinutes(rawMinutesFromMidnight);
  const tz = resolveTimeZone(timeZone);
  const dayOffset = Math.floor(minutesFromMidnight / 1440);
  const remMin = ((minutesFromMidnight % 1440) + 1440) % 1440;
  const targetDate = dayOffset === 0 ? dateISO : addDaysISO(dateISO, dayOffset);
  const [year, month, day] = targetDate.split('-').map(Number);
  const hour = Math.floor(remMin / 60);
  const minute = remMin % 60;

  const utcMs = zonedDateTimeToUtcMs(targetDate, remMin, tz);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offsetMin = Math.round((wallAsUtc - utcMs) / 60_000);

  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const offH = String(Math.floor(abs / 60)).padStart(2, '0');
  const offM = String(abs % 60).padStart(2, '0');
  const pad = (n: number) => String(n).padStart(2, '0');

  return `${targetDate}T${pad(hour)}:${pad(minute)}:00${sign}${offH}:${offM}`;
}

export function formatMinutesHHMM(min: number): string {
  const clamped = clamp(Math.round(min), 0, 1440);
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isoWeekdayFromDate(dateISO: string): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (dow === 0 ? 7 : dow) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

export function computeAiringWatchDate(
  airDateISO: string,
  airOffsetDays: number,
  preferredWeekdays: readonly number[],
): string {
  const available = addDaysISO(airDateISO, airOffsetDays);
  if (!preferredWeekdays || preferredWeekdays.length === 0) return available;
  for (let delta = 0; delta < 7; delta++) {
    const candidate = addDaysISO(available, delta);
    if (preferredWeekdays.includes(isoWeekdayFromDate(candidate))) {
      return candidate;
    }
  }
  return available;
}

export function posterUrlForPath(posterPath: string | null | undefined): string | null {
  return posterPath ? `/api/tmdb/poster?path=${encodeURIComponent(posterPath)}` : null;
}

export function resolveShowTitle(
  show: { name: string; originalName?: string; nameEn?: string; nameCs?: string },
  titleLang: 'en' | 'cs',
): string {
  if (titleLang === 'cs') {
    return show.nameCs || show.name;
  }
  return show.nameEn || show.originalName || show.name;
}

export const TV_TIME_OF_DAY_ORDER = ['morning', 'afternoon', 'evening'] as const;
export type SharedTvTimeOfDay = (typeof TV_TIME_OF_DAY_ORDER)[number];

export function normalizeTvTimeSlots(
  slots: readonly SharedTvTimeOfDay[] | undefined,
  fallback: SharedTvTimeOfDay = 'evening',
): SharedTvTimeOfDay[] {
  const valid = new Set<SharedTvTimeOfDay>();
  if (Array.isArray(slots)) {
    for (const s of slots) {
      if (s === 'morning' || s === 'afternoon' || s === 'evening') {
        valid.add(s);
      }
    }
  }
  if (valid.size === 0) return [fallback];
  return TV_TIME_OF_DAY_ORDER.filter((t) => valid.has(t));
}

export function getShowTimeSlotsForWeekday(
  show: {
    preferredTimeOfDay?: SharedTvTimeOfDay;
    weekdayTimeSlots?: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, SharedTvTimeOfDay[]>>;
  },
  wd: 1 | 2 | 3 | 4 | 5 | 6 | 7,
): SharedTvTimeOfDay[] {
  const fallback = show.preferredTimeOfDay ?? 'evening';
  const raw = show.weekdayTimeSlots?.[wd];
  if (Array.isArray(raw) && raw.length > 0) {
    return normalizeTvTimeSlots(raw, fallback);
  }
  return [fallback];
}
