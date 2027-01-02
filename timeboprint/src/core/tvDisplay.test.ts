import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import type { Block, DayDoc } from '../../shared/types.ts';
import { applyTvActionToDay, buildTvNowState, parseTvNowSecOfDay } from './tvDisplay.ts';

const ISO = '2026-12-29T09:30:00.000Z';

function makeDoc(blocks: Block[]): DayDoc {
  return {
    date: '2026-12-29',
    startHour: 6,
    endHour: 23,
    title: 'Timeboxing',
    quote: 'Stay focused.',
    blocks,
    hiddenTodoistIds: [],
    hiddenCalendarEventIds: [],
  };
}

describe('core/tvDisplay', () => {
  it('computes currentBlock timers, progress, nextBlock, and up to 4 upcomingBlocks', () => {
    const doc = makeDoc([
      { id: 'b1', label: 'Deep Work', startMin: 540, endMin: 630, color: '#d23830', source: 'todoist', projectName: 'Core', priority: 1 },
      { id: 'b2', label: 'Standup', startMin: 660, endMin: 690, color: '#0f97d1', source: 'calendar', calendarName: 'Work' },
      { id: 'b3', label: 'Oběd', startMin: 720, endMin: 780, color: '#eca621', source: 'skeleton' },
      { id: 'b4', label: 'Code Review', startMin: 810, endMin: 870, color: '#44b961', source: 'todoist' },
      { id: 'b5', label: 'Walk', startMin: 900, endMin: 930, color: '#588985', source: 'manual' },
      { id: 'b6', label: 'Dinner', startMin: 1080, endMin: 1140, color: '#eca621', source: 'skeleton' },
    ]);

    // 09:30:15 -> 30m 15s into Deep Work (09:00–10:30, 90 min = 5400 sec)
    const nowSec = 9 * 3600 + 30 * 60 + 15;
    const state = buildTvNowState(doc, { ...DEFAULT_SETTINGS, language: 'en' }, nowSec, ISO);

    expect(state.date).toBe('2026-12-29');
    expect(state.title).toBe('Timeboxing');
    expect(state.quote).toBe('Stay focused.');
    expect(state.language).toBe('en');
    expect(state.serverTimeIso).toBe(ISO);
    expect(state.nowSecOfDay).toBe(nowSec);
    expect(state.nowMin).toBe(570);

    expect(state.currentBlock).toMatchObject({
      id: 'b1',
      label: 'Deep Work',
      startMin: 540,
      endMin: 630,
      startTime: '09:00',
      endTime: '10:30',
      durationMin: 90,
      color: '#d54583',
      source: 'todoist',
      projectName: 'Core',
      priority: 1,
      elapsedSec: 1815,
      remainingSec: 3585,
      totalSec: 5400,
    });
    expect(state.currentBlock?.progress).toBeCloseTo(1815 / 5400, 6);
    expect(state.elapsedSec).toBe(1815);
    expect(state.remainingSec).toBe(3585);
    expect(state.totalSec).toBe(5400);
    expect(state.progress).toBeCloseTo(1815 / 5400, 6);

    expect(state.nextBlock).toMatchObject({
      id: 'b2',
      label: 'Standup',
      startTime: '11:00',
      endTime: '11:30',
      durationMin: 30,
      calendarName: 'Work',
      startsInSec: 11 * 3600 - nowSec,
    });
    expect(state.startsInSec).toBe(11 * 3600 - nowSec);

    expect(state.upcomingBlocks).toHaveLength(4);
    expect(state.upcomingBlocks.map((b) => b.id)).toEqual(['b2', 'b3', 'b4', 'b5']);
  });

  it('prefers active non-skeleton work or media blocks over overlapping skeleton routines', () => {
    const doc = makeDoc([
      { id: 'skel-eve', label: 'Večerní rutina', startMin: 1200, endMin: 1260, color: '#4c7e41', source: 'skeleton' },
      {
        id: 'tv-1',
        label: 'Severance S02E05',
        startMin: 1200,
        endMin: 1250,
        color: '#3077b5',
        source: 'manual',
        sourceId: 'tv:show-1',
        coverUrl: '/api/tmdb/poster?path=%2Fabc.jpg',
      },
    ]);

    // 20:10 -> media block wins over skeleton routine
    const duringMedia = buildTvNowState(doc, DEFAULT_SETTINGS, 20 * 3600 + 10 * 60, ISO);
    expect(duringMedia.currentBlock?.id).toBe('tv-1');
    expect(duringMedia.currentBlock?.coverUrl).toBe('/api/tmdb/poster?path=%2Fabc.jpg');
    expect(duringMedia.remainingSec).toBe(40 * 60);

    // 20:50 -> media ended, remaining 10m of skeleton routine takes over
    const afterMedia = buildTvNowState(doc, DEFAULT_SETTINGS, 20 * 3600 + 50 * 60, ISO);
    expect(afterMedia.currentBlock?.id).toBe('skel-eve');
    expect(afterMedia.remainingSec).toBe(10 * 60);
  });

  it('prefers active non-skeleton work even if skeleton routine ends earlier, and uses earliest-ending within the same tier', () => {
    const doc = makeDoc([
      { id: 'skel-morning', label: 'Ranní rutina', startMin: 420, endMin: 510, color: '#e85e4b', source: 'skeleton' },
      { id: 'skel-breakfast', label: 'Snídaně', startMin: 420, endMin: 480, color: '#eca621', source: 'skeleton' },
      { id: 'work-long', label: 'Deep Focus', startMin: 480, endMin: 660, color: '#d23830', source: 'todoist' },
      { id: 'cal-short', label: 'Sync Call', startMin: 540, endMin: 570, color: '#0f97d1', source: 'calendar' },
    ]);

    // 07:15: both skeleton -> earliest ending (Snídaně 08:00) wins over Ranní rutina (08:30)
    const at0715 = buildTvNowState(doc, DEFAULT_SETTINGS, 7 * 3600 + 15 * 60, ISO);
    expect(at0715.currentBlock?.id).toBe('skel-breakfast');

    // 08:15: Deep Focus (todoist, ends 11:00) beats Ranní rutina (skeleton, ends 08:30)
    const at0815 = buildTvNowState(doc, DEFAULT_SETTINGS, 8 * 3600 + 15 * 60, ISO);
    expect(at0815.currentBlock?.id).toBe('work-long');

    // 09:10: Deep Focus (ends 11:00) vs Sync Call (ends 09:30) — both non-skeleton -> earliest ending wins
    const at0910 = buildTvNowState(doc, DEFAULT_SETTINGS, 9 * 3600 + 10 * 60, ISO);
    expect(at0910.currentBlock?.id).toBe('cal-short');
    expect(at0910.remainingSec).toBe(20 * 60);
  });

  it('keeps nextBlock consistent with overlap precedence at the same start time', () => {
    const doc = makeDoc([
      { id: 'skel-morning', label: 'Ranní rutina', startMin: 420, endMin: 510, color: '#e85e4b', source: 'skeleton' },
      { id: 'skel-breakfast', label: 'Snídaně', startMin: 420, endMin: 480, color: '#eca621', source: 'skeleton' },
    ]);

    const at0659 = buildTvNowState(doc, DEFAULT_SETTINGS, 6 * 3600 + 59 * 60, ISO);
    expect(at0659.currentBlock).toBeNull();
    expect(at0659.nextBlock?.id).toBe('skel-breakfast');
    expect(at0659.startsInSec).toBe(60);

    const at0700 = buildTvNowState(doc, DEFAULT_SETTINGS, 7 * 3600, ISO);
    expect(at0700.currentBlock?.id).toBe('skel-breakfast');
    expect(at0700.elapsedSec).toBe(0);
    expect(at0700.progress).toBe(0);
  });

  it('handles calm free-time gaps and end-of-day with zero active or upcoming blocks', () => {
    const doc = makeDoc([
      { id: 'b1', label: 'Morning Task', startMin: 540, endMin: 600, color: '#d23830', source: 'manual' },
      { id: 'b2', label: 'Afternoon Task', startMin: 840, endMin: 900, color: '#0d939f', source: 'manual' },
    ]);

    // 11:00 free gap between 10:00 and 14:00
    const gap = buildTvNowState(doc, DEFAULT_SETTINGS, 11 * 3600, ISO);
    expect(gap.currentBlock).toBeNull();
    expect(gap.elapsedSec).toBe(0);
    expect(gap.remainingSec).toBe(0);
    expect(gap.totalSec).toBe(0);
    expect(gap.progress).toBe(0);
    expect(gap.nextBlock?.id).toBe('b2');
    expect(gap.startsInSec).toBe(3 * 3600);

    // 22:00 after all blocks
    const late = buildTvNowState(doc, DEFAULT_SETTINGS, 22 * 3600, ISO);
    expect(late.currentBlock).toBeNull();
    expect(late.nextBlock).toBeNull();
    expect(late.upcomingBlocks).toEqual([]);
    expect(late.startsInSec).toBeNull();
  });

  it('supports 7.5-minute half-quarter blocks accurately', () => {
    const doc = makeDoc([
      { id: 'half-q', label: 'Quick Break', startMin: 547.5, endMin: 555, color: '#588985', source: 'manual' },
    ]);

    // 09:07:30 -> 32850s; 09:11:15 -> 33075s (halfway through 450s block)
    const state = buildTvNowState(doc, DEFAULT_SETTINGS, 33075, ISO);
    expect(state.currentBlock).toMatchObject({
      id: 'half-q',
      durationMin: 7.5,
      elapsedSec: 225,
      remainingSec: 225,
      totalSec: 450,
      progress: 0.5,
    });
  });

  it('populates allBlocks timeline with past/current/upcoming statuses, break/meal flags, todayMedia, and birthdays', () => {
    const doc: DayDoc = {
      ...makeDoc([
        { id: 'b-past', label: 'Snídaně', startMin: 480, endMin: 510, color: '#eca621', source: 'skeleton' },
        { id: 'b-now', label: 'Deep Work', startMin: 540, endMin: 630, color: '#d23830', source: 'todoist', completed: false },
        { id: 'b-break', label: 'Krátká pauza', startMin: 630, endMin: 645, color: '#588985', source: 'manual' },
        {
          id: 'b-movie',
          label: 'Dune',
          startMin: 1200,
          endMin: 1320,
          color: '#3077b5',
          source: 'manual',
          sourceId: 'movie:m1',
          coverUrl: '/api/tmdb/poster?path=%2Fdune.jpg',
        },
      ]),
      movies: [
        { id: 'm1', tmdbId: 438631, title: 'Dune', posterPath: '/dune.jpg', runtimeMin: 155 },
      ],
    };

    const settings = {
      ...DEFAULT_SETTINGS,
      books: [
        {
          id: 'bk1',
          title: 'The Talented Mr. Ripley',
          coverUrl: '/api/books/cover/bk1.jpg',
          dominantColor: '#b91c1c',
          palette: ['#b91c1c'],
        },
      ],
    };

    const state = buildTvNowState(doc, settings, 9 * 3600 + 30 * 60, ISO, {
      birthdays: { today: ['Eva'], tomorrow: ['Petr'] },
      extraMedia: [
        { id: 'tv:s1', kind: 'tv', title: 'Severance', coverUrl: '/api/tmdb/poster?path=%2Fsev.jpg' },
      ],
    });

    expect(state.allBlocks.map((b) => [b.id, b.status, Boolean(b.isBreakOrMeal)])).toEqual([
      ['b-past', 'past', true],
      ['b-now', 'current', false],
      ['b-break', 'upcoming', true],
      ['b-movie', 'upcoming', false],
    ]);
    expect(state.nextBlock?.isBreakOrMeal).toBe(true);
    expect(state.todayMedia.map((m) => [m.kind, m.title])).toEqual([
      ['book', 'The Talented Mr. Ripley'],
      ['tv', 'Severance'],
      ['movie', 'Dune'],
    ]);
    expect(state.birthdays).toEqual({ today: ['Eva'], tomorrow: ['Petr'] });
  });

  it('treats 00:00-06:00 as continuous overnight sleep when Spánek covers 23:00-24:00 and 06:00-07:00', () => {
    const doc = makeDoc([
      { id: 'sleep-am', label: 'Spánek', startMin: 360, endMin: 420, color: '#d4be87', source: 'skeleton' },
      { id: 'morning', label: 'Ranní rutina', startMin: 420, endMin: 480, color: '#e85e4b', source: 'skeleton' },
      { id: 'sleep-pm', label: 'Spánek', startMin: 1380, endMin: 1440, color: '#d4be87', source: 'skeleton' },
    ]);

    // 00:30 -> inside overnight sleep 23:00-07:00 (1h30 elapsed, 6h30 remaining, next block is 07:00 Ranní rutina)
    const at0030 = buildTvNowState(doc, DEFAULT_SETTINGS, 30 * 60, ISO);
    expect(at0030.currentBlock).toMatchObject({
      label: 'Spánek',
      startTime: '23:00',
      endTime: '07:00',
      durationMin: 480,
      elapsedSec: 90 * 60,
      remainingSec: 390 * 60,
      totalSec: 480 * 60,
    });
    expect(at0030.nextBlock?.id).toBe('morning');

    // 23:15 -> also shows full 23:00-07:00 overnight sleep window (15m elapsed, 7h45 remaining)
    const at2315 = buildTvNowState(doc, DEFAULT_SETTINGS, 23 * 3600 + 15 * 60, ISO);
    expect(at2315.currentBlock).toMatchObject({
      label: 'Spánek',
      startTime: '23:00',
      endTime: '07:00',
      durationMin: 480,
      elapsedSec: 15 * 60,
      remainingSec: 465 * 60,
      totalSec: 480 * 60,
    });
  });

  it('excludes airing/hiatus shows from settings fallback and respects hasResolvedMedia', () => {
    const doc = makeDoc([]); // 2026-12-29 is Tuesday (ISO weekday 2)
    const settings = {
      ...DEFAULT_SETTINGS,
      tvShows: [
        {
          id: 'airing-hiatus',
          tmdbId: 1,
          name: 'SNL',
          posterPath: '/snl.jpg',
          runtimeMin: 60,
          mode: 'airing' as const,
          weekdays: [2 as const],
          airOffsetDays: 0,
        },
        {
          id: 'lib-active',
          tmdbId: 2,
          name: 'Severance',
          posterPath: '/sev.jpg',
          runtimeMin: 50,
          mode: 'library' as const,
          weekdays: [2 as const],
          airOffsetDays: 0,
        },
      ],
    };

    const withoutResolved = buildTvNowState(doc, settings, 12 * 3600, ISO);
    expect(withoutResolved.todayMedia.map((m) => m.title)).toEqual(['Severance']);

    const withResolvedEmpty = buildTvNowState(doc, settings, 12 * 3600, ISO, {
      extraMedia: [],
      hasResolvedMedia: true,
    });
    expect(withResolvedEmpty.todayMedia).toEqual([]);
  });

  it('applies TV quick actions: start_early, delay, and complete_todoist', () => {
    const doc = makeDoc([
      { id: 'td1', label: 'Write report', startMin: 540, endMin: 600, color: '#d23830', source: 'todoist', sourceId: 'task-1' },
      { id: 'm1', label: 'Review', startMin: 630, endMin: 675, color: '#1e8485', source: 'manual' },
    ]);

    // Delay Review by +15m (10:30-11:15 -> 10:45-11:30)
    const delayed = applyTvActionToDay(doc, { action: 'delay', blockId: 'm1', nowMin: 570, delayMin: 15 });
    expect(delayed.updatedBlock).toMatchObject({ id: 'm1', startMin: 645, endMin: 690 });
    expect(delayed.todoistAction).toBeNull();

    // Start Review early at 09:45 (585) -> moves m1 to 585-630 and trims overlapping td1 to end at 585
    const startedEarly = applyTvActionToDay(doc, { action: 'start_early', blockId: 'm1', nowMin: 585 });
    expect(startedEarly.updatedBlock).toMatchObject({ id: 'm1', startMin: 585, endMin: 630 });
    expect(startedEarly.doc.blocks.find((b) => b.id === 'td1')?.endMin).toBe(585);

    // Complete Todoist task keeps block on sheet with completed=true and requests Todoist close
    const completed = applyTvActionToDay(doc, { action: 'complete_todoist', blockId: 'td1', nowMin: 570 });
    expect(completed.updatedBlock?.completed).toBe(true);
    expect(completed.todoistAction).toBe('close');
    expect(completed.doc.blocks.find((b) => b.id === 'td1')?.completed).toBe(true);
  });

  it('reports simultaneous blocks (concurrentBlocks & nextConcurrent) and Jellyfin playUrl', () => {
    const doc = makeDoc([
      { id: 'bf', label: 'Snídaně', startMin: 525, endMin: 555, color: '#eca621', source: 'skeleton' },
      {
        id: 'fb',
        label: 'Fleabag · S01E03',
        startMin: 525,
        endMin: 547.5,
        color: '#4a1d3f',
        source: 'manual',
        sourceId: 'tv:onair:abc12345',
        coverUrl: '/api/onair/image?itemId=abc12345&tag=xyz',
      },
      { id: 'work', label: 'Police', startMin: 555, endMin: 615, color: '#d97706', source: 'todoist' },
    ]);

    // At 08:40 -> nextBlock is Fleabag (non-skeleton) and nextConcurrent has Snídaně; upcomingBlocks excludes Snídaně
    const before = buildTvNowState(doc, DEFAULT_SETTINGS, 8 * 3600 + 40 * 60, ISO, {
      jellyfinBaseUrl: 'http://192.168.1.10:8096',
      jellyfinServerId: 'srv-99',
      jellyfinUserId: 'usr-7',
      playbackMetaByKey: {
        abc12345: { playableItemId: 'ep-playable-01', playbackPositionMs: 45000 },
      },
    });
    expect(before.nextBlock?.id).toBe('fb');
    expect(before.nextBlock?.jellyfinItemId).toBe('ep-playable-01');
    expect(before.nextBlock?.jellyfinServerId).toBe('srv-99');
    expect(before.nextBlock?.jellyfinUserId).toBe('usr-7');
    expect(before.nextBlock?.playbackPositionMs).toBe(45000);
    expect(before.nextBlock?.playUrl).toBe('http://192.168.1.10:8096/web/index.html#!/details?id=ep-playable-01');
    expect(before.nextConcurrent.map((b) => b.id)).toEqual(['bf']);
    expect(before.upcomingBlocks.map((b) => b.id)).toEqual(['fb', 'work']);

    // At 08:50 -> currentBlock is Fleabag and concurrentBlocks includes Snídaně
    const during = buildTvNowState(doc, DEFAULT_SETTINGS, 8 * 3600 + 50 * 60, ISO, {
      jellyfinBaseUrl: 'http://192.168.1.10:8096',
    });
    expect(during.currentBlock?.id).toBe('fb');
    expect(during.concurrentBlocks.map((b) => b.id)).toEqual(['bf']);
  });

  it('parses nowMin and nowSec query parameters cleanly', () => {
    expect(parseTvNowSecOfDay({ nowSec: '36045', defaultSecOfDay: 0 })).toBe(36045);
    expect(parseTvNowSecOfDay({ nowMin: '600', defaultSecOfDay: 0 })).toBe(36000);
    expect(parseTvNowSecOfDay({ nowMin: '600', nowSec: '45', defaultSecOfDay: 0 })).toBe(36045);
    expect(parseTvNowSecOfDay({ nowMin: '600', nowSec: '36045', defaultSecOfDay: 0 })).toBe(36045);
    expect(parseTvNowSecOfDay({ nowMin: null, nowSec: null, defaultSecOfDay: 12345 })).toBe(12345);
    expect(parseTvNowSecOfDay({ nowSec: '999999', defaultSecOfDay: 0 })).toBe(86400);
    expect(parseTvNowSecOfDay({ nowSec: '-50', defaultSecOfDay: 0 })).toBe(0);
  });

  it('supports tentative flag on blocks and complete_and_next TV action', () => {
    const doc = makeDoc([
      {
        id: 'task-1',
        label: 'Write spec',
        startMin: 540,
        endMin: 600,
        color: '#e05a47',
        source: 'todoist',
        sourceId: 'td-42',
        tentative: true,
      },
      {
        id: 'task-2',
        label: 'Code review',
        startMin: 630,
        endMin: 690,
        color: '#1e8485',
        source: 'manual',
      },
    ]);

    const state = buildTvNowState(doc, DEFAULT_SETTINGS, 560 * 60, ISO);
    expect(state.currentBlock?.tentative).toBe(true);

    const res = applyTvActionToDay(doc, {
      action: 'complete_and_next',
      blockId: 'task-1',
      nowMin: 570,
    });
    expect(res.todoistAction).toBe('close');
    expect(res.updatedBlock?.completed).toBe(true);
    expect(res.updatedBlock?.endMin).toBe(570);
    const pulled = res.doc.blocks.find((b) => b.id === 'task-2');
    expect(pulled?.startMin).toBe(570);
    expect(pulled?.endMin).toBe(630);
  });

  it('assigns dynamic grid palette colors to Todoist/manual blocks instead of using raw default red', () => {
    const doc = makeDoc([
      { id: 'td-a', label: 'Task A', startMin: 540, endMin: 600, color: '#d23830', source: 'todoist', sourceId: 'a' },
      { id: 'td-b', label: 'Task B', startMin: 600, endMin: 660, color: '#d23830', source: 'todoist', sourceId: 'b' },
    ]);
    const state = buildTvNowState(doc, DEFAULT_SETTINGS, 560 * 60, ISO);
    expect(state.currentBlock?.color).toBeTruthy();
    expect(state.nextBlock?.color).toBeTruthy();
    // Touching blocks must receive distinct palette colors matching assignColors() on the grid
    expect(state.currentBlock?.color).not.toBe(state.nextBlock?.color);
  });
});
