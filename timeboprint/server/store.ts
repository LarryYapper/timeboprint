import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeTvTimeSlots } from '../shared/date.ts';
import { CATEGORY, DEFAULT_SETTINGS, DEFAULT_WATCH_TIMES, DEFAULT_WELLBEING } from '../shared/defaults.ts';
import type {
  Block,
  DayDoc,
  IsoWeekday,
  SecretsStatus,
  Settings,
  TvShowConfig,
  TvTimeOfDay,
  WatchDefaultTimes,
  WellbeingSettings,
} from '../shared/types.ts';

export interface StoredSecrets {
  todoistToken?: string;
  detectedTodoistUserId?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRefreshToken?: string;
  googleAccessToken?: string;
  googleTokenExpiry?: number;
  tmdbApiKey?: string;
  onAirServerUrl?: string;
  onAirRemoteUrl?: string;
  onAirAccessToken?: string;
  onAirUserId?: string;
  onAirUsername?: string;
}

export interface BackupPayload {
  version: 2;
  settings: Settings;
  days: Record<string, DayDoc>;
}

export interface LegacyLocalStoragePayload {
  settings?: Record<string, unknown>;
  days?: Record<string, Record<string, unknown>>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertValidDate(date: string): void {
  if (!DATE_RE.test(date)) {
    throw new Error(`Invalid date "${date}". Expected YYYY-MM-DD.`);
  }
}

const LEGACY_CATEGORY_REMAP: Record<string, string> = {
  // Prior default palettes -> sampled Risograph / Bauhaus routine palette
  '#efe7d4': CATEGORY.sleep, '#a5d8ff': CATEGORY.sleep, '#f5c443': CATEGORY.sleep, '#5c6b7a': CATEGORY.sleep, '#fbbf24': CATEGORY.sleep, '#ecc048': CATEGORY.sleep,
  '#e3cd9a': CATEGORY.meal, '#ffc078': CATEGORY.meal, '#fbdd87': CATEGORY.meal, '#c8963e': CATEGORY.meal, '#f59e0b': CATEGORY.meal, '#e49b3b': CATEGORY.meal,
  '#b86a48': CATEGORY.routineRed, '#ff6b6b': CATEGORY.routineRed, '#df4a33': CATEGORY.routineRed, '#b3583f': CATEGORY.routineRed, '#ef4444': CATEGORY.routineRed, '#dc584c': CATEGORY.routineRed,
  '#5f7d5c': CATEGORY.routineGreen, '#51cf66': CATEGORY.routineGreen, '#4f8c52': CATEGORY.routineGreen, '#4a7c66': CATEGORY.routineGreen, '#16a34a': CATEGORY.routineGreen, '#3a9a62': CATEGORY.routineGreen,
  '#4a6076': CATEGORY.routineBlue, '#4dabf7': CATEGORY.routineBlue, '#3f63d6': CATEGORY.routineBlue, '#485d82': CATEGORY.routineBlue, '#2563eb': CATEGORY.routineBlue, '#3e6fd4': CATEGORY.routineBlue,
  '#dcb89a': CATEGORY.recharge, '#ffd43b': CATEGORY.recharge, '#f8c9b1': CATEGORY.recharge, '#d68c72': CATEGORY.recharge, '#fb923c': CATEGORY.recharge, '#ea9a6d': CATEGORY.recharge,
  '#cdd6c5': CATEGORY.relax, '#63e6be': CATEGORY.relax, '#d7e3dc': CATEGORY.relax, '#7c9a8b': CATEGORY.relax, '#2dd4bf': CATEGORY.relax, '#4db6ac': CATEGORY.relax,
  '#e7d8c4': CATEGORY.anki, '#da77f2': CATEGORY.anki, '#f8e7d7': CATEGORY.anki, '#b58d52': CATEGORY.anki, '#a78bfa': CATEGORY.anki, '#9c84d6': CATEGORY.anki,
};

const PREVIOUS_DEFAULT_TASK_PALETTES: string[][] = [
  [
    '#df4a33', '#e87b3e', '#f3a93f', '#f5c443', '#8aae4f',
    '#4f8c52', '#3f9e92', '#3f63d6', '#7d6bb5', '#cf6f86',
  ],
  [
    '#d93829', '#c2550f', '#4f7d19', '#18864b',
    '#0d827a', '#1d64d8', '#6842d8', '#bd3168',
  ],
  [
    '#f43f5e', '#f97316', '#84cc16', '#10b981',
    '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef',
  ],
  [
    '#df4e6e', '#e67e36', '#7eb842', '#2ca67a',
    '#2b9db8', '#4b7ee3', '#7e64d4', '#c258b8',
  ],
];

function matchesColorList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((c, i) => c.toLowerCase() === b[i].toLowerCase());
}

function sanitizeBlock(raw: unknown): Block | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const source = r.source === 'skeleton' || r.source === 'todoist' || r.source === 'calendar' || r.source === 'manual'
    ? r.source
    : 'manual';
  const startMin = typeof r.startMin === 'number' && Number.isFinite(r.startMin) ? r.startMin : 360;
  let endMin = typeof r.endMin === 'number' && Number.isFinite(r.endMin) ? r.endMin : startMin + 15;
  if (source === 'skeleton' && endMin % 60 === 59) endMin += 1;
  if (endMin <= startMin) endMin = startMin + 15;
  const rawColor = typeof r.color === 'string' ? r.color : DEFAULT_SETTINGS.taskPalette[0];
  const color = LEGACY_CATEGORY_REMAP[rawColor.toLowerCase()] ?? rawColor;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    label: typeof r.label === 'string' ? r.label : 'Block',
    startMin,
    endMin,
    color,
    source,
    ...(typeof r.sourceId === 'string' && r.sourceId ? { sourceId: r.sourceId } : {}),
    ...(typeof r.isRecurring === 'boolean' ? { isRecurring: r.isRecurring } : {}),
    ...(r.priority === 1 || r.priority === 2 || r.priority === 3 || r.priority === 4 ? { priority: r.priority } : {}),
    ...(typeof r.projectId === 'string' ? { projectId: r.projectId } : {}),
    ...(typeof r.projectName === 'string' ? { projectName: r.projectName } : {}),
    ...(typeof r.projectColor === 'string' ? { projectColor: r.projectColor } : {}),
    ...(typeof r.calendarId === 'string' ? { calendarId: r.calendarId } : {}),
    ...(typeof r.calendarName === 'string' ? { calendarName: r.calendarName } : {}),
    ...(typeof r.coverUrl === 'string' && r.coverUrl ? { coverUrl: r.coverUrl } : {}),
    ...(typeof r.lockColor === 'boolean' ? { lockColor: r.lockColor } : {}),
  };
}

const POSTER_PATH_RE = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i;

function sanitizeTvShow(raw: unknown): TvShowConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const tmdbId = typeof r.tmdbId === 'number' && Number.isFinite(r.tmdbId) && r.tmdbId > 0
    ? Math.trunc(r.tmdbId)
    : 0;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!tmdbId || !name) return null;

  const posterPath = typeof r.posterPath === 'string' && POSTER_PATH_RE.test(r.posterPath)
    ? r.posterPath
    : null;
  const runtimeRaw = typeof r.runtimeMin === 'number' && Number.isFinite(r.runtimeMin)
    ? Math.round(r.runtimeMin)
    : 45;
  const runtimeMin = Math.max(10, Math.min(240, runtimeRaw));
  const mode = r.mode === 'airing' ? 'airing' : 'library';
  const rawWeekdays = Array.isArray(r.weekdays) ? r.weekdays : [];
  const weekdaySet = new Set<IsoWeekday>();
  for (const w of rawWeekdays) {
    if (typeof w === 'number' && Number.isInteger(w) && w >= 1 && w <= 7) {
      weekdaySet.add(w as IsoWeekday);
    }
  }
  const weekdays = [...weekdaySet].sort((a, b) => a - b);
  const offsetRaw = typeof r.airOffsetDays === 'number' && Number.isFinite(r.airOffsetDays)
    ? Math.trunc(r.airOffsetDays)
    : 1;
  const airOffsetDays = Math.max(-1, Math.min(14, offsetRaw));
  const preferredTimeOfDay =
    r.preferredTimeOfDay === 'morning' || r.preferredTimeOfDay === 'afternoon'
      ? r.preferredTimeOfDay
      : 'evening';

  const rawWeekdaySlots = r.weekdayTimeSlots;
  let weekdayTimeSlots: Partial<Record<IsoWeekday, TvTimeOfDay[]>> | undefined;
  if (rawWeekdaySlots && typeof rawWeekdaySlots === 'object' && !Array.isArray(rawWeekdaySlots)) {
    const cleaned: Partial<Record<IsoWeekday, TvTimeOfDay[]>> = {};
    for (const [k, val] of Object.entries(rawWeekdaySlots as Record<string, unknown>)) {
      const wdNum = Number(k);
      if (!Number.isInteger(wdNum) || wdNum < 1 || wdNum > 7 || !Array.isArray(val)) continue;
      const validSlots = val.filter(
        (v): v is TvTimeOfDay => v === 'morning' || v === 'afternoon' || v === 'evening',
      );
      if (validSlots.length === 0) continue;
      cleaned[wdNum as IsoWeekday] = normalizeTvTimeSlots(validSlots, preferredTimeOfDay);
    }
    if (Object.keys(cleaned).length > 0) {
      weekdayTimeSlots = cleaned;
    }
  }

  return {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    tmdbId,
    name,
    ...(typeof r.nameEn === 'string' && r.nameEn.trim() ? { nameEn: r.nameEn.trim() } : {}),
    ...(typeof r.nameCs === 'string' && r.nameCs.trim() ? { nameCs: r.nameCs.trim() } : {}),
    ...(typeof r.originalName === 'string' && r.originalName.trim() ? { originalName: r.originalName.trim() } : {}),
    posterPath,
    runtimeMin,
    mode,
    ...(r.status === 'waiting' ? { status: 'waiting' as const } : {}),
    weekdays,
    airOffsetDays,
    preferredTimeOfDay,
    ...(weekdayTimeSlots ? { weekdayTimeSlots } : {}),
  };
}

function normalizeWellbeing(raw: Partial<WellbeingSettings> | null | undefined): WellbeingSettings {
  const w = raw && typeof raw === 'object' ? raw : {};
  const clampNum = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : fallback;
  return {
    enabled: typeof w.enabled === 'boolean' ? w.enabled : DEFAULT_WELLBEING.enabled,
    maxWorkStreakMin: clampNum(w.maxWorkStreakMin, DEFAULT_WELLBEING.maxWorkStreakMin, 30, 480),
    minBreakMin: clampNum(w.minBreakMin, DEFAULT_WELLBEING.minBreakMin, 7.5, 120),
    maxHungerGapMin: clampNum(w.maxHungerGapMin, DEFAULT_WELLBEING.maxHungerGapMin, 60, 600),
    requireAfternoonSnack:
      typeof w.requireAfternoonSnack === 'boolean'
        ? w.requireAfternoonSnack
        : DEFAULT_WELLBEING.requireAfternoonSnack,
    requireEveningSnack:
      typeof w.requireEveningSnack === 'boolean'
        ? w.requireEveningSnack
        : DEFAULT_WELLBEING.requireEveningSnack,
    prePrintCheck:
      typeof w.prePrintCheck === 'boolean' ? w.prePrintCheck : DEFAULT_WELLBEING.prePrintCheck,
  };
}

function normalizeWatchDefaultTimes(
  raw: Partial<WatchDefaultTimes> | null | undefined,
): WatchDefaultTimes {
  const w = raw && typeof raw === 'object' ? raw : {};
  const clean = (val: unknown, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(0, Math.min(23 * 60 + 45, Math.round(val / 15) * 15))
      : fallback;
  return {
    morning: clean(w.morning, DEFAULT_WATCH_TIMES.morning),
    afternoon: clean(w.afternoon, DEFAULT_WATCH_TIMES.afternoon),
    evening: clean(w.evening, DEFAULT_WATCH_TIMES.evening),
  };
}

function normalizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const s = raw ?? {};
  const skeleton = Array.isArray(s.skeleton)
    ? s.skeleton.map(sanitizeBlock).filter((b): b is Block => b !== null)
    : DEFAULT_SETTINGS.skeleton.map((b) => ({ ...b }));
  const rawPalette = Array.isArray(s.taskPalette) && s.taskPalette.length > 0
    ? s.taskPalette.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];
  const taskPalette = rawPalette.length === 0 || PREVIOUS_DEFAULT_TASK_PALETTES.some((p) => matchesColorList(rawPalette, p))
    ? [...DEFAULT_SETTINGS.taskPalette]
    : rawPalette;
  const tvShows = Array.isArray(s.tvShows)
    ? s.tvShows.map(sanitizeTvShow).filter((show): show is TvShowConfig => show !== null)
    : [];
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    theme: s.theme === 'dark' || s.theme === 'system' ? s.theme : 'light',
    language: s.language === 'en' ? 'en' : 'cs',
    tvTitleLanguage: s.tvTitleLanguage === 'cs' ? 'cs' : 'en',
    tvHideHiatus: Boolean(s.tvHideHiatus),
    tvDefaultTimes: normalizeWatchDefaultTimes(s.tvDefaultTimes),
    wellbeing: normalizeWellbeing(s.wellbeing),
    tvShows,
    skeleton,
    taskPalette,
    hiddenCalendarIds: Array.isArray(s.hiddenCalendarIds) ? s.hiddenCalendarIds : [],
    todoistProjectRules: s.todoistProjectRules && typeof s.todoistProjectRules === 'object'
      ? s.todoistProjectRules
      : {},
    todoistOpenTarget: s.todoistOpenTarget === 'web' ? 'web' : 'desktop',
    legacyExcludedProjectNames: Array.isArray(s.legacyExcludedProjectNames)
      ? s.legacyExcludedProjectNames
      : DEFAULT_SETTINGS.legacyExcludedProjectNames,
    legacyAssignedOnlyProjectNames: Array.isArray(s.legacyAssignedOnlyProjectNames)
      ? s.legacyAssignedOnlyProjectNames
      : DEFAULT_SETTINGS.legacyAssignedOnlyProjectNames,
    legacyDeselectedCalendarNames: Array.isArray(s.legacyDeselectedCalendarNames)
      ? s.legacyDeselectedCalendarNames
      : [],
  };
}

function normalizeDay(date: string, raw: Partial<DayDoc> | null | undefined, settings: Settings): DayDoc {
  const d = raw ?? {};
  const startHour = typeof d.startHour === 'number' && Number.isFinite(d.startHour)
    ? Math.max(0, Math.min(23, Math.trunc(d.startHour)))
    : settings.defaultStartHour;
  const rawEnd = typeof d.endHour === 'number' && Number.isFinite(d.endHour)
    ? Math.max(0, Math.min(23, Math.trunc(d.endHour)))
    : settings.defaultEndHour;
  const endHour = Math.max(startHour, rawEnd);
  const blocks = Array.isArray(d.blocks)
    ? d.blocks.map(sanitizeBlock).filter((b): b is Block => b !== null)
    : settings.skeleton.map((b) => ({ ...b, id: crypto.randomUUID(), source: 'skeleton' as const }));
  return {
    date,
    startHour,
    endHour,
    title: typeof d.title === 'string' ? d.title : settings.defaultTitle,
    quote: typeof d.quote === 'string' ? d.quote : settings.defaultQuote,
    blocks,
    hiddenTodoistIds: Array.isArray(d.hiddenTodoistIds)
      ? d.hiddenTodoistIds.filter((id): id is string => typeof id === 'string')
      : [],
    hiddenCalendarEventIds: Array.isArray(d.hiddenCalendarEventIds)
      ? d.hiddenCalendarEventIds.filter((id): id is string => typeof id === 'string')
      : [],
    ...(Array.isArray(d.dismissedWellbeingIds) && d.dismissedWellbeingIds.length > 0
      ? {
          dismissedWellbeingIds: d.dismissedWellbeingIds.filter(
            (id): id is string => typeof id === 'string',
          ),
        }
      : {}),
    ...(Array.isArray(d.movies) && d.movies.length > 0
      ? {
          movies: d.movies.filter(
            (m): m is NonNullable<DayDoc['movies']>[number] =>
              Boolean(m && typeof m === 'object' && typeof m.tmdbId === 'number' && typeof m.title === 'string'),
          ),
        }
      : {}),
    ...(Array.isArray(d.printHistory) && d.printHistory.length > 0
      ? {
          printHistory: (d.printHistory as unknown[]).flatMap((r) => {
            // Legacy entries were bare ISO strings.
            if (typeof r === 'string') {
              return Number.isNaN(Date.parse(r)) ? [] : [{ at: r, fingerprint: '' }];
            }
            if (r && typeof r === 'object') {
              const rec = r as { at?: unknown; fingerprint?: unknown };
              if (typeof rec.at === 'string' && !Number.isNaN(Date.parse(rec.at))) {
                return [{ at: rec.at, fingerprint: typeof rec.fingerprint === 'string' ? rec.fingerprint : '' }];
              }
            }
            return [];
          }),
        }
      : {}),
  };
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function readJsonOrNull<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export interface FileStore {
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  getSecrets(): Promise<StoredSecrets>;
  saveSecrets(patch: Partial<StoredSecrets>): Promise<StoredSecrets>;
  getSecretsStatus(redirectUri: string): Promise<SecretsStatus>;
  getDay(date: string): Promise<{ doc: DayDoc; created: boolean }>;
  getOrCreateDay(date: string): Promise<DayDoc>;
  saveDay(doc: DayDoc): Promise<DayDoc>;
  listDays(): Promise<string[]>;
  rollForwardSkeleton(fromDateISO: string): Promise<{ updatedDates: string[]; activeDay?: DayDoc }>;
  exportBackup(): Promise<BackupPayload>;
  importBackup(payload: unknown): Promise<{ settings: Settings; importedDays: number }>;
  importLegacyLocalStorage(payload: LegacyLocalStoragePayload): Promise<{ importedDays: number; migratedSettings: boolean }>;
}

export function createFileStore(dataDir: string): FileStore {
  const settingsPath = path.join(dataDir, 'settings.json');
  const secretsPath = path.join(dataDir, 'secrets.json');
  const daysDir = path.join(dataDir, 'days');
  const dayPath = (date: string) => {
    assertValidDate(date);
    return path.join(daysDir, `${date}.json`);
  };

  async function getSettings(): Promise<Settings> {
    const existing = await readJsonOrNull<Partial<Settings>>(settingsPath);
    return normalizeSettings(existing);
  }

  async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
    const current = await getSettings();
    const next = normalizeSettings({ ...current, ...patch });
    await atomicWriteJson(settingsPath, next);
    return next;
  }

  async function getSecrets(): Promise<StoredSecrets> {
    return (await readJsonOrNull<StoredSecrets>(secretsPath)) ?? {};
  }

  async function saveSecrets(patch: Partial<StoredSecrets>): Promise<StoredSecrets> {
    const current = await getSecrets();
    const next: StoredSecrets = { ...current, ...patch };
    for (const [k, v] of Object.entries(next)) {
      if (v === undefined || v === '') {
        delete (next as Record<string, unknown>)[k];
      }
    }
    await atomicWriteJson(secretsPath, next);
    return next;
  }

  async function getSecretsStatus(redirectUri: string): Promise<SecretsStatus> {
    const s = await getSecrets();
    return {
      hasTodoistToken: Boolean(s.todoistToken),
      todoistUserIdDetected: s.detectedTodoistUserId ?? null,
      hasGoogleCredentials: Boolean(s.googleClientId && s.googleClientSecret),
      googleClientId: s.googleClientId ?? '',
      googleConnected: Boolean(s.googleClientId && s.googleClientSecret && s.googleRefreshToken),
      googleRedirectUri: redirectUri,
      hasTmdbKey: Boolean(s.tmdbApiKey),
      onAirConnected: Boolean((s.onAirServerUrl || s.onAirRemoteUrl) && s.onAirAccessToken),
      onAirServerUrl: s.onAirServerUrl ?? '',
      onAirRemoteUrl: s.onAirRemoteUrl ?? '',
      onAirUsername: s.onAirUsername ?? '',
    };
  }

  async function getDay(date: string): Promise<{ doc: DayDoc; created: boolean }> {
    assertValidDate(date);
    const settings = await getSettings();
    const existing = await readJsonOrNull<Partial<DayDoc>>(dayPath(date));
    if (existing) {
      return { doc: normalizeDay(date, existing, settings), created: false };
    }
    const createdDoc = normalizeDay(date, null, settings);
    await atomicWriteJson(dayPath(date), createdDoc);
    return { doc: createdDoc, created: true };
  }

  async function getOrCreateDay(date: string): Promise<DayDoc> {
    const { doc } = await getDay(date);
    return doc;
  }

  async function saveDay(doc: DayDoc): Promise<DayDoc> {
    assertValidDate(doc.date);
    const settings = await getSettings();
    const normalized = normalizeDay(doc.date, doc, settings);
    await atomicWriteJson(dayPath(doc.date), normalized);
    return normalized;
  }

  async function listDays(): Promise<string[]> {
    try {
      const entries = await fs.readdir(daysDir);
      return entries
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .filter((d) => DATE_RE.test(d))
        .sort();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  async function rollForwardSkeleton(fromDateISO: string): Promise<{ updatedDates: string[]; activeDay?: DayDoc }> {
    assertValidDate(fromDateISO);
    const settings = await getSettings();
    const dates = await listDays();
    const updatedDates: string[] = [];
    let activeDay: DayDoc | undefined;

    for (const d of dates) {
      if (d < fromDateISO) continue;
      const { doc } = await getDay(d);
      const nonSkeleton = doc.blocks.filter((b) => b.source !== 'skeleton');
      const freshSkeleton: Block[] = settings.skeleton.map((b) => ({
        ...b,
        id: crypto.randomUUID(),
        source: 'skeleton',
      }));
      const next = await saveDay({ ...doc, blocks: [...freshSkeleton, ...nonSkeleton] });
      updatedDates.push(d);
      if (d === fromDateISO) activeDay = next;
    }
    return { updatedDates, activeDay };
  }

  async function exportBackup(): Promise<BackupPayload> {
    const settings = await getSettings();
    const dates = await listDays();
    const days: Record<string, DayDoc> = {};
    for (const d of dates) {
      days[d] = await getOrCreateDay(d);
    }
    return { version: 2, settings, days };
  }

  async function importBackup(payload: unknown): Promise<{ settings: Settings; importedDays: number }> {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid backup payload.');
    const obj = payload as Record<string, unknown>;

    // Support both v2 server backup and v1 localStorage exportAll format.
    if (obj.version === 1 && obj.data && typeof obj.data === 'object') {
      const rawData = obj.data as Record<string, string>;
      const legacy: LegacyLocalStoragePayload = { days: {} };
      for (const [k, v] of Object.entries(rawData)) {
        if (k === 'settings' && typeof v === 'string') {
          legacy.settings = JSON.parse(v) as Record<string, unknown>;
        } else if (k.startsWith('day:') && typeof v === 'string') {
          legacy.days![k.slice(4)] = JSON.parse(v) as Record<string, unknown>;
        }
      }
      const res = await importLegacyLocalStorage(legacy);
      return { settings: await getSettings(), importedDays: res.importedDays };
    }

    const nextSettings = obj.settings
      ? await saveSettings(obj.settings as Partial<Settings>)
      : await getSettings();
    let importedDays = 0;
    if (obj.days && typeof obj.days === 'object') {
      for (const [date, day] of Object.entries(obj.days as Record<string, unknown>)) {
        if (!DATE_RE.test(date) || !day || typeof day !== 'object') continue;
        await saveDay({ ...(day as DayDoc), date });
        importedDays++;
      }
    }
    return { settings: nextSettings, importedDays };
  }

  async function importLegacyLocalStorage(payload: LegacyLocalStoragePayload): Promise<{ importedDays: number; migratedSettings: boolean }> {
    let migratedSettings = false;
    if (payload.settings && typeof payload.settings === 'object') {
      const ls = payload.settings;
      const patch: Partial<Settings> = {};
      if (Array.isArray(ls.skeleton)) {
        patch.skeleton = ls.skeleton.map(sanitizeBlock).filter((b): b is Block => b !== null);
      }
      if (Array.isArray(ls.taskPalette)) {
        patch.taskPalette = ls.taskPalette.filter((c): c is string => typeof c === 'string');
      }
      if (typeof ls.birthdayCalendar === 'string' && ls.birthdayCalendar.trim()) {
        patch.birthdayCalendarName = ls.birthdayCalendar.trim();
      }
      if (typeof ls.todoistUserId === 'string' && ls.todoistUserId.trim()) {
        patch.todoistUserId = ls.todoistUserId.trim();
      }
      if (Array.isArray(ls.excludedTodoistProjects)) {
        patch.legacyExcludedProjectNames = ls.excludedTodoistProjects.filter((s): s is string => typeof s === 'string' && !!s.trim());
      }
      if (Array.isArray(ls.assignedOnlyProjects)) {
        patch.legacyAssignedOnlyProjectNames = ls.assignedOnlyProjects.filter((s): s is string => typeof s === 'string' && !!s.trim());
      }
      if (Array.isArray(ls.deselectedCalendars)) {
        patch.legacyDeselectedCalendarNames = ls.deselectedCalendars.filter((s): s is string => typeof s === 'string' && !!s.trim());
      }
      await saveSettings(patch);

      const secretPatch: Partial<StoredSecrets> = {};
      if (typeof ls.todoistToken === 'string' && ls.todoistToken.trim()) {
        secretPatch.todoistToken = ls.todoistToken.trim();
      }
      if (typeof ls.googleClientId === 'string' && ls.googleClientId.trim()) {
        secretPatch.googleClientId = ls.googleClientId.trim();
      }
      if (Object.keys(secretPatch).length > 0) {
        await saveSecrets(secretPatch);
      }
      migratedSettings = true;
    }

    let importedDays = 0;
    const settings = await getSettings();
    if (payload.days && typeof payload.days === 'object') {
      for (const [date, rawDay] of Object.entries(payload.days)) {
        if (!DATE_RE.test(date) || !rawDay || typeof rawDay !== 'object') continue;
        const d = rawDay as Record<string, unknown>;
        const existingBlocks = Array.isArray(d.blocks) ? d.blocks : [];
        const doc = normalizeDay(date, {
          date,
          startHour: typeof d.startHour === 'number' ? d.startHour : settings.defaultStartHour,
          endHour: typeof d.endHour === 'number' ? d.endHour : settings.defaultEndHour,
          title: typeof d.title === 'string' ? d.title : settings.defaultTitle,
          quote: typeof d.quote === 'string' ? d.quote : settings.defaultQuote,
          blocks: existingBlocks as Block[],
          hiddenTodoistIds: [],
          hiddenCalendarEventIds: [],
        }, settings);
        await saveDay(doc);
        importedDays++;
      }
    }
    return { importedDays, migratedSettings };
  }

  return {
    getSettings,
    saveSettings,
    getSecrets,
    saveSecrets,
    getSecretsStatus,
    getDay,
    getOrCreateDay,
    saveDay,
    listDays,
    rollForwardSkeleton,
    exportBackup,
    importBackup,
    importLegacyLocalStorage,
  };
}
