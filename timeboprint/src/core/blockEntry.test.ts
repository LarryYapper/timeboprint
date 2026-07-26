import { describe, it, expect } from 'vitest';
import { hhmm, parseTime, parseEntry } from './blockEntry';

describe('hhmm', () => {
  it('formats minutes-from-midnight as bare HHMM digits', () => {
    expect(hhmm(6 * 60)).toBe('0600');
    expect(hhmm(9 * 60 + 30)).toBe('0930');
    expect(hhmm(23 * 60 + 45)).toBe('2345');
  });
});

describe('parseTime', () => {
  it('parses colon-free and colon forms', () => {
    expect(parseTime('9')).toBe(540);
    expect(parseTime('09')).toBe(540);
    expect(parseTime('930')).toBe(570);
    expect(parseTime('0930')).toBe(570);
    expect(parseTime('09:30')).toBe(570);
  });

  it('rejects out-of-range and garbage', () => {
    expect(parseTime('2460')).toBeNull(); // 24:60
    expect(parseTime('nope')).toBeNull();
    expect(parseTime('')).toBeNull();
  });
});

describe('parseEntry', () => {
  it('splits time, label, and trailing duration', () => {
    expect(parseEntry('1700 Do laundry 60')).toEqual({ startMin: 1020, label: 'Do laundry', durMin: 60 });
  });

  it('defaults label to "New" and duration to 15', () => {
    expect(parseEntry('9')).toEqual({ startMin: 540, label: 'New', durMin: 15 });
    expect(parseEntry('930 Gym')).toEqual({ startMin: 570, label: 'Gym', durMin: 15 });
  });

  it('returns null when the time token is unparseable', () => {
    expect(parseEntry('nonsense')).toBeNull();
    expect(parseEntry('')).toBeNull();
  });
});
