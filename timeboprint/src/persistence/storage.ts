import type { DayDoc, Settings } from '../core/model';
import { migrateDay, migrateSettings } from './migrate';

const DAY_PREFIX = 'day:';
const SETTINGS_KEY = 'settings';

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    // QuotaExceededError or private-mode failure: surface but never throw into the UI flow.
    console.error('Storage write failed', key, e);
  }
}

export function saveDay(doc: DayDoc): void {
  safeSet(DAY_PREFIX + doc.date, JSON.stringify(doc));
}

export function loadDay(date: string): DayDoc | null {
  const raw = localStorage.getItem(DAY_PREFIX + date);
  return raw ? migrateDay(JSON.parse(raw) as DayDoc) : null;
}

export function listDays(): string[] {
  const dates: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(DAY_PREFIX)) dates.push(k.slice(DAY_PREFIX.length));
  }
  return dates.sort();
}

export function saveSettings(s: Settings): void {
  safeSet(SETTINGS_KEY, JSON.stringify(s));
}

export function loadSettings(): Settings | null {
  const raw = localStorage.getItem(SETTINGS_KEY);
  return raw ? migrateSettings(JSON.parse(raw) as Settings) : null;
}

export function exportAll(): string {
  const dump: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(DAY_PREFIX) || k === SETTINGS_KEY) dump[k] = localStorage.getItem(k)!;
  }
  return JSON.stringify({ version: 1, data: dump }, null, 2);
}

export function importAll(json: string): void {
  const parsed = JSON.parse(json) as { version: number; data: Record<string, string> };
  for (const [k, v] of Object.entries(parsed.data)) safeSet(k, v);
}
