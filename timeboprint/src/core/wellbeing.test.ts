import { describe, expect, it } from 'vitest';
import { CATEGORY, DEFAULT_SKELETON } from '../../shared/defaults.ts';
import type { Block, DayDoc } from '../../shared/types.ts';
import { createBlock } from './model';
import {
  analyzeWellbeing,
  classifyBlock,
  formatDurationHuman,
  formatMinHHMM,
} from './wellbeing';

const h = (hr: number, min = 0) => hr * 60 + min;

function mkDoc(blocks: Block[]): DayDoc {
  return {
    date: '2026-12-14',
    startHour: 6,
    endHour: 23,
    title: 'Timeboxing',
    quote: 'q',
    blocks,
    hiddenTodoistIds: [],
    hiddenCalendarEventIds: [],
  };
}

describe('classifyBlock', () => {
  it('distinguishes sleep, food, breaks, neutral routines, and work accurately in Czech & English', () => {
    for (const skel of DEFAULT_SKELETON) {
      const kind = classifyBlock(skel);
      if (skel.label === 'Spánek') expect(kind).toBe('sleep');
      else if (['Snídaně', 'Oběd', 'Večeře'].includes(skel.label)) expect(kind).toBe('food');
      else expect(kind).toBe('routine'); // Ranní / Večerní / Noční rutina
    }

    expect(
      classifyBlock(
        createBlock({ label: 'Večerní rutina', startMin: h(20), endMin: h(21), color: CATEGORY.routineGreen, source: 'skeleton' }),
      ),
    ).toBe('routine');

    expect(
      classifyBlock(
        createBlock({ label: 'Najíst se', startMin: h(18, 45), endMin: h(19), color: '#d23830', source: 'manual' }),
      ),
    ).toBe('food');

    expect(
      classifyBlock(
        createBlock({ label: 'Odpolední svačina', startMin: h(15, 30), endMin: h(15, 45), color: '#0f97d1', source: 'manual' }),
      ),
    ).toBe('food');

    expect(
      classifyBlock(
        createBlock({ label: 'Krátká pauza / procházka', startMin: h(10, 30), endMin: h(10, 45), color: '#44b961', source: 'manual' }),
      ),
    ).toBe('break');

    expect(
      classifyBlock(
        createBlock({ label: 'Poslat Novému prezentaci', startMin: h(9), endMin: h(10), color: '#3077b5', source: 'todoist', sourceId: '1' }),
      ),
    ).toBe('work');
  });
});

describe('analyzeWellbeing — breaks & continuous work', () => {
  const fullFuelSkeleton: Block[] = [
    ...DEFAULT_SKELETON,
    createBlock({ id: 'sn-am', label: 'Svačina', startMin: h(10), endMin: h(10, 15), color: CATEGORY.meal, source: 'manual' }),
    createBlock({ id: 'sn-pm', label: 'Svačina', startMin: h(15, 30), endMin: h(15, 45), color: CATEGORY.meal, source: 'manual' }),
    createBlock({ id: 'sn-ev', label: 'Svačina', startMin: h(21), endMin: h(21, 15), color: CATEGORY.meal, source: 'manual' }),
  ];

  it('returns zero issues on an empty uninitialized day', () => {
    expect(analyzeWellbeing(mkDoc([])).issues).toEqual([]);
  });

  it('allows 2h of work followed by a >=15m unscheduled empty gap before another 2h block', () => {
    const doc = mkDoc([
      ...fullFuelSkeleton,
      createBlock({ label: 'Hluboká práce 1', startMin: h(13), endMin: h(15), color: '#3077b5', source: 'todoist', sourceId: '1' }),
      // 15:00-15:15 is empty (15m break), 15:30-15:45 is Svačina
      createBlock({ label: 'Hluboká práce 2', startMin: h(15, 45), endMin: h(17, 45), color: '#0d939f', source: 'todoist', sourceId: '2' }),
    ]);
    const report = analyzeWellbeing(doc);
    expect(report.issues).toEqual([]);
  });

  it('does not count a 7.5m half-block gap as a full 15m break, and resolves when a 15m Pauza is added', () => {
    const doc = mkDoc([
      ...fullFuelSkeleton,
      createBlock({ label: 'Úkol A', startMin: h(13), endMin: h(14, 15), color: '#3077b5', source: 'manual' }),
      // Only 7.5m free gap (14:15 -> 14:22.5)
      createBlock({ label: 'Úkol B', startMin: h(14, 22.5), endMin: h(15, 30), color: '#0d939f', source: 'manual' }),
    ]);
    // 75m + 67.5m = 142.5m > 120m
    const report = analyzeWellbeing(doc);
    const breakIssues = report.issues.filter((i) => i.kind === 'break_needed');
    expect(breakIssues).toHaveLength(1);
    expect(breakIssues[0].durationMin).toBe(142.5);

    // Apply 1-click quick fix at suggestedStartMin (even overlapping packed work blocks!)
    const fixedDoc = mkDoc([
      ...doc.blocks,
      createBlock({
        label: 'Pauza',
        startMin: breakIssues[0].suggestedStartMin,
        endMin: breakIssues[0].suggestedStartMin + breakIssues[0].suggestedDurationMin,
        color: CATEGORY.relax,
        source: 'manual',
      }),
    ]);
    expect(analyzeWellbeing(fixedDoc).issues.filter((i) => i.kind === 'break_needed')).toEqual([]);
  });

  it('treats routines as neutral (Ranní rutina + 2h work is OK, but 1.5h work + routine + 1h work without break warns)', () => {
    const okDoc = mkDoc([
      ...fullFuelSkeleton,
      // Ranní rutina ends at 08:30; immediate 1.5h work 08:30-10:00 before Svačina
      createBlock({ label: 'Ranní blok práce', startMin: h(8, 30), endMin: h(10), color: '#3077b5', source: 'manual' }),
    ]);
    expect(analyzeWellbeing(okDoc).issues).toEqual([]);

    const fatigueAcrossRoutine = mkDoc([
      ...DEFAULT_SKELETON,
      createBlock({ label: 'Svačina', startMin: h(10), endMin: h(10, 15), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'Svačina', startMin: h(15, 30), endMin: h(15, 45), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'Svačina', startMin: h(22, 45), endMin: h(23), color: CATEGORY.meal, source: 'manual' }),
      // 19:00-20:00 work (60m) + 20:00-21:00 Večerní rutina (neutral) + 21:00-22:15 work (75m) = 135m > 120m
      createBlock({ label: 'Studium 1', startMin: h(19), endMin: h(20), color: '#3077b5', source: 'manual' }),
      createBlock({ label: 'Studium 2', startMin: h(21), endMin: h(22, 15), color: '#0d939f', source: 'manual' }),
    ]);
    const brk = analyzeWellbeing(fatigueAcrossRoutine).issues.filter((i) => i.kind === 'break_needed');
    expect(brk).toHaveLength(1);
    expect(brk[0].durationMin).toBe(135);
  });
});

describe('analyzeWellbeing — hunger gaps & afternoon/evening snacks', () => {
  it('flags morning >3.5h hunger gap, missing afternoon Svačina, and missing evening Svačina without duplicates, and resolves all via suggested slots', () => {
    let doc = mkDoc([...DEFAULT_SKELETON]);
    const initial = analyzeWellbeing(doc);

    expect(initial.issues.map((i) => i.kind)).toEqual([
      'hunger_gap',              // 08:00 - 12:00 (4h > 3.5h)
      'missing_afternoon_snack', // 13:00 - 18:00 (5h, Oběd -> Večeře)
      'missing_evening_snack',   // 19:00 - 23:00 (4h, Večeře -> Spánek)
    ]);

    // Morning snack around 10:00, afternoon around 15:30, evening picks free slot 21:00 (avoiding 20-21 Večerní rutina!)
    expect(formatMinHHMM(initial.issues[0].suggestedStartMin)).toBe('10:00');
    expect(formatMinHHMM(initial.issues[1].suggestedStartMin)).toBe('15:30');
    expect(formatMinHHMM(initial.issues[2].suggestedStartMin)).toBe('21:00');

    for (const issue of initial.issues) {
      doc = mkDoc([
        ...doc.blocks,
        createBlock({
          label: 'Svačina',
          startMin: issue.suggestedStartMin,
          endMin: issue.suggestedStartMin + issue.suggestedDurationMin,
          color: CATEGORY.meal,
          source: 'manual',
        }),
      ]);
    }

    expect(analyzeWellbeing(doc).issues).toEqual([]);
  });

  it('still requires an evening Svačina after a late Večeře even when the gap before sleep is <= 3.5h', () => {
    const lateDinnerSkeleton = DEFAULT_SKELETON.map((b) =>
      b.label === 'Večeře' ? { ...b, startMin: h(19, 30), endMin: h(20, 30) } : b,
    );
    const doc = mkDoc([
      ...lateDinnerSkeleton,
      createBlock({ label: 'Svačina', startMin: h(10), endMin: h(10, 15), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'Svačina', startMin: h(16), endMin: h(16, 15), color: CATEGORY.meal, source: 'manual' }),
    ]);
    // 20:30 -> 23:00 is 2.5h (<= 3.5h), yet evening Svačina is still required every day
    const issues = analyzeWellbeing(doc).issues;
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe('missing_evening_snack');
    expect(issues[0].startMin).toBe(h(20, 30));
    expect(issues[0].endMin).toBe(h(23));
  });

  it('does not suggest an evening snack right after dinner even if 19:00-20:00 is empty and 21:00-23:00 is busy', () => {
    const doc = mkDoc([
      ...DEFAULT_SKELETON,
      createBlock({ label: 'Svačina', startMin: h(10), endMin: h(10, 15), color: CATEGORY.meal, source: 'manual' }),
      createBlock({ label: 'Svačina', startMin: h(15, 30), endMin: h(15, 45), color: CATEGORY.meal, source: 'manual' }),
      // 19:00-20:00 is empty, 20:00-21:00 is Večerní rutina, 21:00-23:00 is busy with work
      createBlock({ label: 'Začít počítat ManEko', startMin: h(21), endMin: h(23), color: '#e27e1c', source: 'todoist', sourceId: '3' }),
    ]);
    const eveIssue = analyzeWellbeing(doc).issues.find((i) => i.kind === 'missing_evening_snack');
    expect(eveIssue).toBeDefined();
    // Must be at least 90m after Večeře (19:00) -> 20:30 or later (20:45 on Večerní rutina, not 19:45!)
    expect(eveIssue!.suggestedStartMin).toBeGreaterThanOrEqual(h(20, 30));
    expect(formatMinHHMM(eveIssue!.suggestedStartMin)).toBe('20:45');
  });

  it('treats TV shows, movies, and book blocks as restful leisure rather than work fatigue', () => {
    const doc = mkDoc([
      createBlock({ label: 'Past Lives', startMin: h(19), endMin: h(21, 30), color: '#588985', source: 'manual', sourceId: 'movie:123' }),
      createBlock({ label: 'Severance · S02E01', startMin: h(14), endMin: h(16, 30), color: '#588985', source: 'manual', sourceId: 'tv:show1' }),
    ]);
    const report = analyzeWellbeing(doc, {
      requireAfternoonSnack: false,
      requireEveningSnack: false,
      maxHungerGapMin: 1440,
    });
    expect(report.issues).toEqual([]);
  });

  it('formats durations naturally in Czech and English', () => {
    expect(formatDurationHuman(180, 'cs')).toBe('3 h');
    expect(formatDurationHuman(210, 'cs')).toBe('3,5 h');
    expect(formatDurationHuman(45, 'cs')).toBe('45 min');
    expect(formatDurationHuman(210, 'en')).toBe('3.5h');
    expect(formatDurationHuman(135, 'en')).toBe('2h 15m');
  });
});
