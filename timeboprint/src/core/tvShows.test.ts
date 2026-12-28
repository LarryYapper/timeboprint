import { describe, expect, it } from 'vitest';
import { CATEGORY, DEFAULT_SKELETON } from '../../shared/defaults.ts';
import type { Block, DayDoc, TvShowConfig } from '../../shared/types.ts';
import { createBlock } from './model';
import { findEveningWatchSlot, findWatchSlot, mergeTvDayItems } from './tvShows';
import { analyzeWellbeing } from './wellbeing';

const h = (hr: number, min = 0) => hr * 60 + min;

function mkDoc(blocks: Block[]): DayDoc {
  return {
    date: '2026-12-15',
    startHour: 6,
    endHour: 23,
    title: 'Timeboxing',
    quote: 'q',
    blocks,
    hiddenTodoistIds: [],
    hiddenCalendarEventIds: [],
  };
}

describe('mergeTvDayItems', () => {
  it('merges library weekday matches and remote airing items in show config order', () => {
    const shows: TvShowConfig[] = [
      {
        id: 'lib-1',
        tmdbId: 1,
        name: 'House',
        posterPath: '/house.jpg',
        runtimeMin: 45,
        mode: 'library',
        weekdays: [2], // Tuesday 2026-12-15
        airOffsetDays: 1,
      },
      {
        id: 'air-1',
        tmdbId: 2,
        name: 'The Daily Show',
        posterPath: '/daily.jpg',
        runtimeMin: 30,
        mode: 'airing',
        weekdays: [],
        airOffsetDays: 1,
      },
      {
        id: 'lib-2',
        tmdbId: 3,
        name: 'Scrubs',
        posterPath: '/scrubs.jpg',
        runtimeMin: 22,
        mode: 'library',
        weekdays: [5], // Friday only
        airOffsetDays: 1,
      },
    ];

    const merged = mergeTvDayItems('2026-12-15', shows, [
      {
        showId: 'air-1',
        tmdbId: 2,
        name: 'The Daily Show',
        posterUrl: '/api/tmdb/poster?path=%2Fdaily.jpg',
        runtimeMin: 30,
        mode: 'airing',
        episodeCode: 'S30E42',
      },
    ], 'en');

    expect(merged.map((m) => [m.name, m.episodeCode ?? null])).toEqual([
      ['House', null],
      ['The Daily Show', 'S30E42'],
    ]);

    const bilingual: TvShowConfig[] = [
      { ...shows[0], nameEn: 'House', nameCs: 'Dr. House', preferredTimeOfDay: 'morning' },
    ];
    expect(mergeTvDayItems('2026-12-15', bilingual, [], 'cs')[0].name).toBe('Dr. House');
    expect(mergeTvDayItems('2026-12-15', bilingual, [], 'en')[0].name).toBe('House');
    expect(mergeTvDayItems('2026-12-15', bilingual, [], 'en')[0].preferredTimeOfDay).toBe('morning');

    // Multi-slot on same day emits both morning and evening items sorted morning -> evening
    const multiSlot: TvShowConfig[] = [
      {
        ...shows[0],
        weekdayTimeSlots: { 2: ['evening', 'morning'] },
      },
    ];
    const twoSlots = mergeTvDayItems('2026-12-15', multiSlot, [], 'en');
    expect(twoSlots).toHaveLength(2);
    expect(twoSlots.map((x) => [x.preferredTimeOfDay, x.slotCountOnDay])).toEqual([
      ['morning', 2],
      ['evening', 2],
    ]);
  });
});

describe('findWatchSlot & wellbeing compatibility', () => {
  it('places morning, afternoon, and evening episodes into the corresponding free windows', () => {
    const doc = mkDoc([...DEFAULT_SKELETON]);
    // Snídaně 7-8, Ranní rutina 7-8:30 -> Morning free slot is 08:30
    expect(findWatchSlot(doc, 45, 'morning')).toBe(h(8, 30));
    // Oběd 12-13 -> Afternoon free slot is 13:00
    expect(findWatchSlot(doc, 45, 'afternoon')).toBe(h(13));
    // Večeře 18-19 -> Evening free slot is 19:00
    expect(findWatchSlot(doc, 45, 'evening')).toBe(h(19));
    expect(findEveningWatchSlot(doc, 45)).toBe(h(19));

    // If 19:00-20:00 is taken by work, skips 20:00-21:00 Večerní rutina and uses 21:00-21:45!
    const busy19 = mkDoc([
      ...DEFAULT_SKELETON,
      createBlock({ label: 'Deep work', startMin: h(19), endMin: h(20), color: '#3077b5', source: 'manual' }),
    ]);
    expect(findEveningWatchSlot(busy19, 45)).toBe(h(21));

    // And placing a TV block with CATEGORY.relax never creates work-fatigue warnings
    const docWithTv = mkDoc([
      ...DEFAULT_SKELETON,
      createBlock({ label: 'Svačina', startMin: h(10), endMin: h(10, 15), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'Svačina', startMin: h(15, 30), endMin: h(15, 45), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'Svačina', startMin: h(20, 45), endMin: h(21), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'House', startMin: h(19), endMin: h(19, 45), color: CATEGORY.relax, source: 'manual', sourceId: 'tv:lib-1' }),
    ]);
    expect(analyzeWellbeing(docWithTv).issues).toEqual([]);
  });

  it('respects configured default watch times for morning, afternoon, and evening', () => {
    const doc = mkDoc([
      createBlock({ label: 'Večeře', startMin: h(18), endMin: h(19), color: CATEGORY.meal, source: 'skeleton' }),
      createBlock({ label: 'Večerní rutina', startMin: h(19), endMin: h(19, 45), color: CATEGORY.routineGreen, source: 'skeleton' }),
      createBlock({ label: 'Spánek', startMin: h(23), endMin: h(24), color: CATEGORY.sleep, source: 'skeleton' }),
    ]);
    // Without defaultTimes, 19:45 is free so it picks 19:45; with evening: 20:00 it starts at 20:00!
    expect(findWatchSlot(doc, 45, 'evening')).toBe(h(19, 45));
    expect(findWatchSlot(doc, 45, 'evening', { morning: h(8, 30), afternoon: h(14, 30), evening: h(20) })).toBe(h(20));
    expect(findWatchSlot(doc, 45, 'morning', { morning: h(8, 30), afternoon: h(14, 30), evening: h(20) })).toBe(h(8, 30));
    expect(findWatchSlot(doc, 45, 'afternoon', { morning: h(8, 30), afternoon: h(14, 30), evening: h(20) })).toBe(h(14, 30));
  });
});
