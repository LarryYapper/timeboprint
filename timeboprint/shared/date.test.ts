import { describe, it, expect } from 'vitest';
import { addDaysISO, toRfc3339InZone, zonedDateTimeToUtcMs, zonedParts, normalizeName } from './date.ts';

describe('shared/date', () => {
  it('adds days across month and year boundaries without UTC drift', () => {
    expect(addDaysISO('2026-06-30', 1)).toBe('2026-07-01');
    expect(addDaysISO('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('computes exact UTC ms and RFC3339 offset in Europe/Prague (CEST +02:00 & CET +01:00)', () => {
    // Summer (CEST = +02:00)
    const summerUtc = zonedDateTimeToUtcMs('2026-06-07', 9 * 60, 'Europe/Prague');
    expect(new Date(summerUtc).toISOString()).toBe('2026-06-07T07:00:00.000Z');
    expect(toRfc3339InZone('2026-06-07', 9 * 60, 'Europe/Prague')).toBe('2026-06-07T09:00:00+02:00');

    // Winter (CET = +01:00)
    const winterUtc = zonedDateTimeToUtcMs('2026-12-13', 9 * 60, 'Europe/Prague');
    expect(new Date(winterUtc).toISOString()).toBe('2026-12-13T08:00:00.000Z');
    expect(toRfc3339InZone('2026-12-13', 9 * 60, 'Europe/Prague')).toBe('2026-12-13T09:00:00+01:00');
  });

  it('extracts zoned parts accurately', () => {
    const p = zonedParts(new Date('2026-06-07T22:30:00.000Z'), 'Europe/Prague');
    expect(p.dateISO).toBe('2026-06-08');
    expect(p.minutesFromMidnight).toBe(30);
  });

  it('normalizes emoji and punctuation for fallback name matching', () => {
    expect(normalizeName('🔄 Zvykovník')).toBe('zvykovník');
    expect(normalizeName('🥳 Přání k narozeninám')).toBe('přání k narozeninám');
  });
});
