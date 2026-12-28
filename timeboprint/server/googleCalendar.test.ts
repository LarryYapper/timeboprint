// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/defaults.ts';
import { fetchGoogleCalendarDay } from './googleCalendar.ts';
import { createFileStore, type FileStore } from './store.ts';

describe('server/googleCalendar', () => {
  let dir: string;
  let store: FileStore;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timeboprint-gcal-'));
    store = createFileStore(dir);
    await store.saveSecrets({
      googleClientId: 'cid',
      googleClientSecret: 'csec',
      googleRefreshToken: 'ref',
      googleAccessToken: 'acc',
      googleTokenExpiry: Date.now() + 600_000,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('handles birthdays without UTC+2 off-by-one leakage, clips overnight events, filters declined/workingLocation, and survives partial calendar failures', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/calendarList')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              { id: 'bday', summary: 'Project: 🥳 Přání k narozeninám' },
              { id: 'work', summary: 'Work', backgroundColor: '#2563eb' },
              { id: 'broken', summary: 'Broken Cal' },
              { id: 'hidden', summary: 'Hidden Cal' },
            ],
          }),
        } as Response;
      }
      if (url.includes('/calendars/bday/events')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              { id: 'b1', summary: 'Alice', start: { date: '2026-06-07' }, end: { date: '2026-06-08' } },
              // Next day's birthday — must NOT appear on today, but belongs in nextWeek
              { id: 'b2', summary: 'Bob Tomorrow', start: { date: '2026-06-08' }, end: { date: '2026-06-09' } },
              // Later same month (+13 days) -> thisMonth
              { id: 'b3', summary: 'Carol Month', start: { date: '2026-06-20' }, end: { date: '2026-06-21' } },
              // Next month -> excluded from this month
              { id: 'b4', summary: 'Dan NextMonth', start: { date: '2026-07-02' }, end: { date: '2026-07-03' } },
            ],
          }),
        } as Response;
      }
      if (url.includes('/calendars/work/events')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              { id: 'allday', summary: 'Company Offsite', start: { date: '2026-06-07' }, end: { date: '2026-06-08' } },
              { id: 'declined', summary: 'Skip Me', status: 'confirmed', start: { dateTime: '2026-06-07T09:00:00+02:00' }, end: { dateTime: '2026-06-07T10:00:00+02:00' }, attendees: [{ self: true, responseStatus: 'declined' }] },
              { id: 'wloc', summary: 'Home', eventType: 'workingLocation', start: { dateTime: '2026-06-07T09:00:00+02:00' }, end: { dateTime: '2026-06-07T17:00:00+02:00' } },
              // Overnight event ending at 00:00 next day
              { id: 'overnight', summary: 'Late Deploy', start: { dateTime: '2026-06-07T22:00:00+02:00' }, end: { dateTime: '2026-06-08T00:00:00+02:00' } },
            ],
          }),
        } as Response;
      }
      if (url.includes('/calendars/broken/events')) {
        return { ok: false, status: 404, json: async () => ({ error: { message: 'Not Found' } }) } as Response;
      }
      throw new Error(`Unexpected fetch to ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchGoogleCalendarDay(store, {
      date: '2026-06-07',
      timeZone: 'Europe/Prague',
      settings: {
        ...DEFAULT_SETTINGS,
        hiddenCalendarIds: ['hidden'],
      },
    });

    expect(res.birthdays).toEqual(['Alice']);
    expect(res.upcomingBirthdays).toEqual({
      today: ['Alice'],
      nextWeek: [{ name: 'Bob Tomorrow', date: '2026-06-08' }],
      thisMonth: [{ name: 'Carol Month', date: '2026-06-20' }],
    });
    expect(res.allDayEvents.map((e) => e.summary)).toEqual(['Company Offsite']);
    expect(res.timedEvents).toHaveLength(1);
    expect(res.timedEvents[0]).toMatchObject({
      id: 'cal:work:overnight',
      summary: 'Late Deploy',
      startMin: 22 * 60,
      endMin: 24 * 60,
    });
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('Broken Cal');
  });
});
