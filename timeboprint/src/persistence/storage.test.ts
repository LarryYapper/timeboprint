import { describe, it, expect, beforeEach } from 'vitest';
import { saveDay, loadDay, listDays, saveSettings, loadSettings, exportAll, importAll } from './storage';
import { newDay, type Settings } from '../core/model';

const settings: Settings = { skeleton: [], categories: [], taskPalette: ['#f00'], deselectedCalendars: [] };

beforeEach(() => localStorage.clear());

describe('day archive', () => {
  it('saves and loads a day by date', () => {
    const d = newDay('2026-06-03', settings);
    saveDay(d);
    expect(loadDay('2026-06-03')?.date).toBe('2026-06-03');
  });
  it('loadDay returns null for unknown date', () => {
    expect(loadDay('1999-01-01')).toBeNull();
  });
  it('listDays returns sorted dates', () => {
    saveDay(newDay('2026-06-05', settings));
    saveDay(newDay('2026-06-03', settings));
    expect(listDays()).toEqual(['2026-06-03', '2026-06-05']);
  });
});

describe('settings', () => {
  it('round-trips settings', () => {
    saveSettings(settings);
    expect(loadSettings()?.taskPalette).toEqual(['#f00']);
  });
});

describe('backup', () => {
  it('export then import restores everything', () => {
    saveDay(newDay('2026-06-03', settings));
    saveSettings(settings);
    const blob = exportAll();
    localStorage.clear();
    importAll(blob);
    expect(loadDay('2026-06-03')).not.toBeNull();
    expect(loadSettings()).not.toBeNull();
  });
});
