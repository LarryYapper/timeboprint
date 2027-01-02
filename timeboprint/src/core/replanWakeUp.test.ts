import { describe, expect, it } from 'vitest';
import { CATEGORY, DEFAULT_QUOTE, DEFAULT_TITLE } from '../../shared/defaults.ts';
import type { Block, DayDoc } from '../../shared/types.ts';
import { defaultWakeUpMinutes, replanWakeUp } from './replanWakeUp';

const h = (hr: number, min = 0) => hr * 60 + min;

function makeDoc(blocks: Block[]): DayDoc {
  return {
    date: '2026-12-18',
    startHour: 6,
    endHour: 23,
    title: DEFAULT_TITLE,
    quote: DEFAULT_QUOTE,
    blocks,
    hiddenTodoistIds: [],
    hiddenCalendarEventIds: [],
  };
}

function skeletonSet(morningEndMin = h(8, 30)): Block[] {
  return [
    { id: 'sleep-am', label: 'Spánek', startMin: h(6), endMin: h(7), color: CATEGORY.sleep, source: 'skeleton' },
    { id: 'morning', label: 'Ranní rutina', startMin: h(7), endMin: morningEndMin, color: CATEGORY.routineRed, source: 'skeleton' },
    { id: 'breakfast', label: 'Snídaně', startMin: h(7), endMin: h(8), color: CATEGORY.meal, source: 'skeleton' },
    { id: 'lunch', label: 'Oběd', startMin: h(12), endMin: h(13), color: CATEGORY.meal, source: 'skeleton' },
    { id: 'dinner', label: 'Večeře', startMin: h(18), endMin: h(19), color: CATEGORY.meal, source: 'skeleton' },
    { id: 'evening', label: 'Večerní rutina', startMin: h(20), endMin: h(21), color: CATEGORY.routineGreen, source: 'skeleton' },
    { id: 'night', label: 'Noční rutina', startMin: h(22), endMin: h(23), color: CATEGORY.routineBlue, source: 'skeleton' },
    { id: 'sleep-pm', label: 'Spánek', startMin: h(23), endMin: h(24), color: CATEGORY.sleep, source: 'skeleton' },
  ];
}

describe('defaultWakeUpMinutes', () => {
  it('snaps current time to 15-minute intervals', () => {
    expect(defaultWakeUpMinutes(new Date(2026, 11, 18, 10, 21))).toBe(h(10, 15));
    expect(defaultWakeUpMinutes(new Date(2026, 11, 18, 10, 23))).toBe(h(10, 30));
  });
});

describe('replanWakeUp', () => {
  it('extends morning Spánek, halves Ranní rutina (90->45, 60->30, 15->15 min), and places Snídaně right after', () => {
    const doc90 = makeDoc(skeletonSet(h(8, 30)));
    const res90 = replanWakeUp(doc90, h(8, 30));
    const byId = (blocks: Block[], id: string) => blocks.find((b) => b.id === id)!;

    expect(byId(res90.nextDoc.blocks, 'sleep-am')).toMatchObject({ startMin: h(6), endMin: h(8, 30) });
    expect(byId(res90.nextDoc.blocks, 'morning')).toMatchObject({ startMin: h(8, 30), endMin: h(9, 15) });
    expect(byId(res90.nextDoc.blocks, 'breakfast')).toMatchObject({ startMin: h(9, 15), endMin: h(10, 15) });
    // 10:15 to 12:00 is 105m -> Wait: breakfast ends at 10:15, lunch is at 12:00 (105m gap < 120m!) -> check lunch rule next
    expect(res90.changes.find((c) => c.blockId === 'morning')?.halved).toBe(true);

    const doc60 = makeDoc(skeletonSet(h(8, 0)));
    const res60 = replanWakeUp(doc60, h(8, 30));
    expect(byId(res60.nextDoc.blocks, 'morning')).toMatchObject({ startMin: h(8, 30), endMin: h(9, 0) });
    expect(byId(res60.nextDoc.blocks, 'breakfast')).toMatchObject({ startMin: h(9, 0), endMin: h(10, 0) });
    expect(byId(res60.nextDoc.blocks, 'lunch')).toMatchObject({ startMin: h(12, 0), endMin: h(13, 0) });

    const doc15 = makeDoc(skeletonSet(h(7, 15)));
    const res15 = replanWakeUp(doc15, h(8, 0));
    expect(byId(res15.nextDoc.blocks, 'morning')).toMatchObject({ startMin: h(8, 0), endMin: h(8, 15) });
  });

  it('keeps Oběd fixed when Snídaně ends at least 2h before Oběd, and shifts Oběd skipping GCal events when within 2h', () => {
    // 08:30 wake + 30m routine + 60m breakfast => ends 10:00 (exactly 2h before 12:00) -> Oběd stays at 12:00
    const docOk = makeDoc(skeletonSet(h(8, 0)));
    const resOk = replanWakeUp(docOk, h(8, 30));
    expect(resOk.nextDoc.blocks.find((b) => b.id === 'lunch')).toMatchObject({
      startMin: h(12),
      endMin: h(13),
    });

    // 10:15 wake + 45m routine + 60m breakfast => ends 12:00; minLunchStart = 14:00
    // With GCal 13:30-14:30, Oběd shifts to 14:30-15:30!
    const docLate = makeDoc([
      ...skeletonSet(h(8, 30)),
      {
        id: 'cal-1',
        label: 'Meeting',
        startMin: h(13, 30),
        endMin: h(14, 30),
        color: '#e5e7eb',
        source: 'calendar',
      },
    ]);
    const resLate = replanWakeUp(docLate, h(10, 15));
    expect(resLate.nextDoc.blocks.find((b) => b.id === 'morning')).toMatchObject({
      startMin: h(10, 15),
      endMin: h(11),
    });
    expect(resLate.nextDoc.blocks.find((b) => b.id === 'breakfast')).toMatchObject({
      startMin: h(11),
      endMin: h(12),
    });
    expect(resLate.nextDoc.blocks.find((b) => b.id === 'lunch')).toMatchObject({
      startMin: h(14, 30),
      endMin: h(15, 30),
    });
    expect(resLate.nextDoc.blocks.find((b) => b.id === 'dinner')).toMatchObject({
      startMin: h(18),
      endMin: h(19),
    });
  });

  it('ripples displaced tasks in chronological order, skips GCal events, and leaves non-colliding afternoon tasks intact', () => {
    const doc = makeDoc([
      ...skeletonSet(h(8, 0)), // wake 08:30 -> routine 08:30-09:00, breakfast 09:00-10:00 (2h before lunch)
      { id: 't1', label: 'Task 1', startMin: h(8), endMin: h(9), color: CATEGORY.anki, source: 'todoist', sourceId: 'td1' },
      { id: 't2', label: 'Task 2', startMin: h(9, 30), endMin: h(10, 30), color: CATEGORY.anki, source: 'manual' },
      { id: 'cal', label: 'Lecture', startMin: h(10), endMin: h(11), color: '#e5e7eb', source: 'calendar' },
      { id: 't3', label: 'Task 3', startMin: h(16), endMin: h(17), color: CATEGORY.anki, source: 'todoist', sourceId: 'td3' },
    ]);

    const res = replanWakeUp(doc, h(8, 30));
    const find = (id: string) => res.nextDoc.blocks.find((b) => b.id === id)!;

    // 10:00-11:00 is Lecture (fixed), so t1 (60m) skips Lecture -> 11:00-12:00
    // 12:00-13:00 is Oběd (fixed), so t2 (60m) moves to 13:00-14:00
    // t3 at 16:00-17:00 doesn't collide -> stays 16:00-17:00
    expect(find('t1')).toMatchObject({ startMin: h(11), endMin: h(12) });
    expect(find('t2')).toMatchObject({ startMin: h(13), endMin: h(14) });
    expect(find('cal')).toMatchObject({ startMin: h(10), endMin: h(11) });
    expect(find('t3')).toMatchObject({ startMin: h(16), endMin: h(17) });
    expect(res.overflowed).toHaveLength(0);
  });

  it('spills blocks that cannot fit before Večerní rutina into evening and reports them as overflowed', () => {
    const doc = makeDoc([
      ...skeletonSet(h(8, 0)), // Večerní rutina 20:00-21:00, Noční rutina 22:00-23:00
      // Wake at 17:00 -> routine 17:00-17:30, breakfast 17:30-18:00? Wait, 60m breakfast -> 17:30-18:30 (fixed Večeře is 18-19, lunch moved to 20:30 or 21?)
      // Use wake at 15:00 with a 3h block and 2h block so only 16:30-18:00 (90m) + 19:00-20:00 (60m) exist before 20:00
      { id: 't1', label: 'Deep Work', startMin: h(9), endMin: h(12), color: CATEGORY.anki, source: 'todoist', sourceId: 'td1' },
    ]);

    const res = replanWakeUp(doc, h(15, 0));
    // morning 15:00-15:30, breakfast 15:30-16:30; 16:30-18:00 is 90m, 18-19 dinner, 19-20 is 60m, 20-21 evening routine.
    // Lunch (60m) has minLunchStart 18:30 -> placed at 19:00-20:00 before dinner? Wait: preDinnerLimit=18:00, so lunch skips Večeře to 19:00-20:00.
    // Deep Work (180m) cannot fit before 20:00 (bedtimeBoundaryMin) and spills to post-21:00/dayEnd.
    expect(res.overflowed.length).toBe(1);
    expect(res.overflowed[0].blockId).toBe('t1');
    expect(res.overflowed[0].overflowed).toBe(true);
    expect(res.nextDoc.blocks.find((b) => b.id === 't1')).toBeTruthy();
  });

  it('preserves evening movie after Večerní rutina, never piles overflowing blocks onto Spánek/Noční rutina, and defers unplaceable Todoist tasks to tomorrow', () => {
    const doc = makeDoc([
      ...skeletonSet(h(8, 0)), // Večerní rutina 20-21, Noční rutina 22-23, Spánek 23-24
      // Packed daytime tasks (every hour 08:00-12:00 and 13:00-18:00 and 19:00-20:00)
      { id: 't1', label: 'Task 1', startMin: h(8), endMin: h(10), color: CATEGORY.anki, source: 'todoist', sourceId: 'td1', priority: 1 },
      { id: 't2', label: 'Task 2', startMin: h(10), endMin: h(12), color: CATEGORY.anki, source: 'todoist', sourceId: 'td2', priority: 4 },
      { id: 't3', label: 'Task 3', startMin: h(14), endMin: h(18), color: CATEGORY.anki, source: 'todoist', sourceId: 'td3', priority: 2 },
      { id: 't4', label: 'Task 4', startMin: h(19), endMin: h(20), color: CATEGORY.anki, source: 'todoist', sourceId: 'td4', priority: 1 },
      // Evening movie intentionally scheduled after Večerní rutina (21:00-22:00)
      { id: 'movie', label: 'Y Tu Mamá También', startMin: h(21), endMin: h(22), color: '#5c8a3c', source: 'manual', sourceId: 'movie:onair:m1' },
    ]);

    // Wake up at 09:30 -> routine 09:30-10:00, breakfast 10:00-11:00, lunch shifts to 13:00-14:00 (2h gap)
    const res = replanWakeUp(doc, h(9, 30), { applyTriageCuts: true });

    // Evening movie stays untouched at 21:00-22:00 and is NEVER in overflowed!
    const movie = res.nextDoc.blocks.find((b) => b.id === 'movie');
    expect(movie).toMatchObject({ startMin: h(21), endMin: h(22) });
    expect(res.overflowed.some((c) => c.blockId === 'movie')).toBe(false);

    // High-priority P1 tasks (t1, t4) survive even though t4 was later in the day, while heavy P4 task (t2) is weeded out to Tomorrow!
    expect(res.nextDoc.blocks.find((b) => b.id === 't1')).toBeTruthy();
    expect(res.nextDoc.blocks.find((b) => b.id === 't4')).toBeTruthy();
    expect(res.deferredBlocks.some((b) => b.id === 't2')).toBe(true);
    expect(res.nextDoc.blocks.find((b) => b.id === 't2')).toBeUndefined();

    // ZERO overlapping blocks anywhere on the resulting sheet!
    const sorted = [...res.nextDoc.blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].startMin).toBeGreaterThanOrEqual(sorted[i - 1].endMin);
    }
  });

  it('weeds out heavy P4 tasks before short quick wins, supports skipDaytimeMedia, and honors user Keep/Tomorrow overrides', () => {
    // Wake at 13:00 -> routine 13:00-13:30, breakfast 13:30-14:30, lunch 16:30-17:30, dinner 18:00-19:00, evening 20:00-21:00
    // Daytime free windows before 20:00: 14:30-16:30 (120m), 17:30-18:00 (30m), 19:00-20:00 (60m) => 210m total
    const doc = makeDoc([
      ...skeletonSet(h(8, 0)),
      { id: 'heavy-p4', label: 'Heavy Low Prio', startMin: h(9), endMin: h(11), color: CATEGORY.anki, source: 'todoist', sourceId: 'td-heavy', priority: 4 }, // 120m
      { id: 'quick-p4', label: 'Quick Win', startMin: h(11), endMin: h(11, 15), color: CATEGORY.anki, source: 'todoist', sourceId: 'td-quick', priority: 4 }, // 15m
      { id: 'important-p1', label: 'Exam Prep', startMin: h(15), endMin: h(17), color: CATEGORY.anki, source: 'todoist', sourceId: 'td-p1', priority: 1 }, // 120m
      { id: 'day-tv', label: 'Explained · S01E03', startMin: h(14), endMin: h(15), color: '#eab308', source: 'manual', sourceId: 'tv:explained' }, // 60m
    ]);

    // Default: keeps Exam Prep (120m), daytime TV (60m), Quick Win (15m) = 195m <= 210m, and cuts Heavy Low Prio (120m) to Tomorrow!
    const resDefault = replanWakeUp(doc, h(13, 0), { applyTriageCuts: true });
    expect(resDefault.nextDoc.blocks.find((b) => b.id === 'important-p1')).toBeTruthy();
    expect(resDefault.nextDoc.blocks.find((b) => b.id === 'quick-p4')).toBeTruthy();
    expect(resDefault.nextDoc.blocks.find((b) => b.id === 'day-tv')).toBeTruthy();
    expect(resDefault.triage.find((t) => t.blockId === 'heavy-p4')).toMatchObject({
      action: 'tomorrow',
      reason: 'heavy_low_priority_cut',
    });

    // Toggling skipDaytimeMedia cuts daytime TV (60m) to unschedule, freeing space!
    const resSkipTv = replanWakeUp(doc, h(13, 0), { applyTriageCuts: true, skipDaytimeMedia: true });
    expect(resSkipTv.triage.find((t) => t.blockId === 'day-tv')).toMatchObject({
      action: 'unschedule',
      reason: 'media_skipped',
    });

    // Pinning heavy-p4 ('keep') keeps it on today's sheet and weeds out a lower-ranked task instead
    const resPinned = replanWakeUp(doc, h(13, 0), {
      applyTriageCuts: true,
      overrides: { 'heavy-p4': 'keep' },
    });
    expect(resPinned.nextDoc.blocks.find((b) => b.id === 'heavy-p4')).toBeTruthy();
    expect(resPinned.triage.find((t) => t.blockId === 'heavy-p4')?.reason).toBe('pinned');
  });
});
