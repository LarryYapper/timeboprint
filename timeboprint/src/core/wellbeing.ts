import { CATEGORY, DEFAULT_WELLBEING } from '../../shared/defaults.ts';
import type { AppLanguage, Block, DayDoc, WellbeingSettings } from '../../shared/types.ts';

export type BlockWellbeingKind = 'sleep' | 'food' | 'break' | 'routine' | 'work';

export type WellbeingIssueKind =
  | 'break_needed'
  | 'hunger_gap'
  | 'missing_afternoon_snack'
  | 'missing_evening_snack';

export type WellbeingFixKind = 'break' | 'snack';

export interface WellbeingIssue {
  id: string;
  kind: WellbeingIssueKind;
  fixKind: WellbeingFixKind;
  startMin: number;
  endMin: number;
  /** Continuous work minutes (for break_needed) or food-free awake minutes (for hunger/snack). */
  durationMin: number;
  /** Recommended 15-min block start time to resolve this issue with 1 click. */
  suggestedStartMin: number;
  suggestedDurationMin: number;
  /** Ranked alternative 15-min start times (including suggestedStartMin first, up to 3 options). */
  candidateSlots?: number[];
}

export interface WellbeingReport {
  enabled: boolean;
  awakeStartMin: number;
  awakeEndMin: number;
  issues: WellbeingIssue[];
}

const QUICK_FIX_DUR = 15;

export function stripDiacriticsLower(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const SLEEP_RE = /\b(spanek|spat|usnout|sleep|bedtime)\b/;
// Careful: "vecere"/"veceri" matches dinner ("večeře"), never "vecerni" ("Večerní rutina").
const FOOD_RE =
  /\b(svacin\w*|svaca|snidan\w*|obed|obedv\w*|vecer[ei]|jidl\w*|najist|jist|ovoce|jogurt\w*|protein\w*|smoothie|polevk\w*|snack\w*|breakfast|lunch|dinner|supper|meal\w*|eat|eating|food)\b/;
const BREAK_RE =
  /\b(pauz\w*|prestavk\w*|odpocin\w*|oddech\w*|relax\w*|prochazk\w*|protahn\w*|stretching|slofik|meditac\w*|dechov\w*|break|rest|walk|nap|recharge|breather|stretch)\b/;
const LUNCH_RE = /\b(obed|obedv\w*|lunch)\b/;
const DINNER_RE = /\b(vecer[ei]|dinner|supper)\b/;

export function classifyBlock(block: Block): BlockWellbeingKind {
  const norm = stripDiacriticsLower(block.label);
  const colorLower = block.color.toLowerCase();

  if (
    SLEEP_RE.test(norm)
    || (block.source === 'skeleton' && colorLower === CATEGORY.sleep.toLowerCase())
  ) {
    return 'sleep';
  }

  if (FOOD_RE.test(norm) || colorLower === CATEGORY.meal.toLowerCase()) {
    return 'food';
  }

  // Leisure media blocks (TV shows, movies, books) are restful — never count as work fatigue.
  if (
    block.sourceId?.startsWith('tv:')
    || block.sourceId?.startsWith('movie:')
    || block.sourceId?.startsWith('book:')
  ) {
    return 'break';
  }

  if (
    BREAK_RE.test(norm)
    || ((colorLower === CATEGORY.relax.toLowerCase()
      || colorLower === CATEGORY.recharge.toLowerCase())
      && block.source !== 'todoist'
      && block.source !== 'calendar')
  ) {
    return 'break';
  }

  if (block.source === 'skeleton') {
    return 'routine';
  }

  return 'work';
}

interface Interval {
  startMin: number;
  endMin: number;
}

function mergeIntervals(items: Interval[]): Interval[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const merged: Interval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = merged[merged.length - 1];
    if (cur.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, cur.endMin);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

export function resolveWellbeingSettings(
  raw: Partial<WellbeingSettings> | undefined,
): WellbeingSettings {
  return {
    ...DEFAULT_WELLBEING,
    ...(raw ?? {}),
  };
}

function computeAwakeWindow(doc: DayDoc, classified: Array<{ block: Block; kind: BlockWellbeingKind }>): Interval {
  const dayStart = doc.startHour * 60;
  const dayEnd = (doc.endHour + 1) * 60;
  const sleeps = mergeIntervals(
    classified
      .filter((c) => c.kind === 'sleep')
      .map(({ block }) => ({
        startMin: Math.max(dayStart, block.startMin),
        endMin: Math.min(dayEnd, block.endMin),
      }))
      .filter((iv) => iv.endMin > iv.startMin),
  );

  let awakeStart = dayStart;
  let awakeEnd = dayEnd;
  for (const s of sleeps) {
    if (s.startMin <= dayStart + 60 && s.endMin <= 12 * 60) {
      awakeStart = Math.max(awakeStart, s.endMin);
    }
    if (s.endMin >= dayEnd - 60 && s.startMin >= 18 * 60) {
      awakeEnd = Math.min(awakeEnd, s.startMin);
    }
  }
  if (awakeEnd <= awakeStart) {
    return { startMin: dayStart, endMin: dayEnd };
  }
  return { startMin: awakeStart, endMin: awakeEnd };
}

/**
 * Overlap priority tiers when picking a slot for a break or snack:
 * 0 = completely free slot
 * 1 = only routine / leisure (e.g. evening routine or TV)
 * 2 = overlaps movable work (Todoist / manual)
 * 3 = overlaps a fixed Google Calendar event (avoid whenever possible)
 */
function overlapTier(
  classified: Array<{ block: Block; kind: BlockWellbeingKind }>,
  startMin: number,
  endMin: number,
): 0 | 1 | 2 | 3 {
  let worst: 0 | 1 | 2 | 3 = 0;
  for (const { block, kind } of classified) {
    if (block.endMin <= startMin || block.startMin >= endMin) continue;
    if (block.source === 'calendar') return 3;
    if (kind !== 'routine' && kind !== 'break') {
      if (worst < 2) worst = 2;
    } else if (worst < 1) {
      worst = 1;
    }
  }
  return worst;
}

const NIGHT_ROUTINE_RE = /\b(nocni|night|bedtime)\b/;

function pickDistinctTopSlots(sortedCandidates: number[], maxCount = 3): number[] {
  const picked: number[] = [];
  for (const s of sortedCandidates) {
    if (picked.every((p) => Math.abs(p - s) >= 30)) {
      picked.push(s);
      if (picked.length >= maxCount) break;
    }
  }
  if (picked.length === 0 && sortedCandidates.length > 0) {
    picked.push(sortedCandidates[0]);
  }
  return picked;
}

function snap15(min: number): number {
  return Math.round(min / 15) * 15;
}

/** On equal distance from the ideal midpoint, prefer clean :00, then :30, then :15/:45. */
function slotNeatness(min: number): number {
  if (min % 60 === 0) return 0;
  if (min % 30 === 0) return 1;
  return 2;
}

function workMinutesBetween(
  classified: Array<{ block: Block; kind: BlockWellbeingKind }>,
  fromMin: number,
  toMin: number,
): number {
  if (toMin <= fromMin) return 0;
  const points = new Set<number>([fromMin, toMin]);
  for (const { block } of classified) {
    if (block.startMin > fromMin && block.startMin < toMin) points.add(block.startMin);
    if (block.endMin > fromMin && block.endMin < toMin) points.add(block.endMin);
  }
  const sorted = [...points].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const t0 = sorted[i];
    const t1 = sorted[i + 1];
    const mid = (t0 + t1) / 2;
    const hasRest = classified.some(
      ({ block, kind }) =>
        (kind === 'break' || kind === 'food' || kind === 'sleep')
        && block.startMin <= mid
        && block.endMin >= mid,
    );
    if (hasRest) continue;
    const hasWork = classified.some(
      ({ block, kind }) => kind === 'work' && block.startMin <= mid && block.endMin >= mid,
    );
    if (hasWork) total += t1 - t0;
  }
  return total;
}

function chooseBreakSlots(
  classified: Array<{ block: Block; kind: BlockWellbeingKind }>,
  rangeStart: number,
  rangeEnd: number,
  maxWorkMin: number,
  dayStart: number,
  dayEnd: number,
): number[] {
  const dur = QUICK_FIX_DUR;
  const minS = Math.max(dayStart, Math.ceil(rangeStart / 15) * 15);
  const maxS = Math.min(dayEnd - dur, Math.floor((rangeEnd - dur) / 15) * 15);
  if (maxS <= minS) {
    return [Math.max(dayStart, Math.min(dayEnd - dur, snap15((rangeStart + rangeEnd - dur) / 2)))];
  }

  const allCandidates: number[] = [];
  for (let s = minS; s <= maxS; s += 15) {
    if (s > rangeStart && s + dur < rangeEnd) {
      allCandidates.push(s);
    }
  }
  if (allCandidates.length === 0) {
    return [Math.max(dayStart, Math.min(dayEnd - dur, snap15((rangeStart + rangeEnd - dur) / 2)))];
  }

  // Prefer slots where 1 break keeps both before & after <= maxWorkMin
  const bothValid = allCandidates.filter(
    (s) =>
      workMinutesBetween(classified, rangeStart, s) <= maxWorkMin
      && workMinutesBetween(classified, s + dur, rangeEnd) <= maxWorkMin,
  );

  // If the streak is too long for 1 break to fix both halves, fix the first maxWorkMin chunk cleanly
  const firstValid =
    bothValid.length > 0
      ? bothValid
      : allCandidates.filter((s) => {
          const wb = workMinutesBetween(classified, rangeStart, s);
          return wb >= Math.max(30, maxWorkMin - 45) && wb <= maxWorkMin;
        });

  const pool = firstValid.length > 0 ? firstValid : allCandidates;
  const idealTarget =
    bothValid.length > 0
      ? (rangeStart + rangeEnd - dur) / 2
      : Math.min(rangeEnd - dur, rangeStart + maxWorkMin - dur);

  const ranked = [...pool].sort((a, b) => {
    const tierDiff = overlapTier(classified, a, a + dur) - overlapTier(classified, b, b + dur);
    if (tierDiff !== 0) return tierDiff;
    const distDiff = Math.abs(a - idealTarget) - Math.abs(b - idealTarget);
    if (distDiff !== 0) return distDiff;
    return slotNeatness(a) - slotNeatness(b);
  });
  return pickDistinctTopSlots(ranked, 3);
}

function chooseSnackSlots(
  classified: Array<{ block: Block; kind: BlockWellbeingKind }>,
  rangeStart: number,
  rangeEnd: number,
  maxHungerGapMin: number,
  dayStart: number,
  dayEnd: number,
  hardMaxEnd?: number,
): number[] {
  const dur = QUICK_FIX_DUR;
  const span = rangeEnd - rangeStart;
  // Don't suggest a snack right after a meal ends or right before the next meal/sleep.
  const minAfterStart = span >= 210 ? 90 : Math.max(15, Math.floor((span - dur) / 3));
  const minBeforeEnd = span >= 210 ? 60 : Math.max(15, Math.floor((span - dur) / 3));
  let winStart = rangeStart + minAfterStart;
  let winEnd = rangeEnd - dur - minBeforeEnd;

  if (span - dur <= 2 * maxHungerGapMin) {
    const low = Math.max(rangeStart + minAfterStart, rangeEnd - dur - maxHungerGapMin);
    const high = Math.min(rangeEnd - dur - minBeforeEnd, rangeStart + maxHungerGapMin);
    if (low <= high) {
      winStart = low;
      winEnd = high;
    }
  } else {
    // Very long gap (> ~7h): place first snack before maxHungerGapMin expires
    winStart = Math.max(rangeStart + 90, rangeStart + maxHungerGapMin - 60);
    winEnd = Math.min(rangeEnd - dur - 15, rangeStart + maxHungerGapMin);
  }

  if (hardMaxEnd !== undefined) {
    winEnd = Math.min(winEnd, hardMaxEnd - dur);
  }

  const minS = Math.max(dayStart, Math.ceil(winStart / 15) * 15);
  const maxS = Math.min(dayEnd - dur, Math.floor(winEnd / 15) * 15);
  const idealMid = Math.max(winStart, Math.min(winEnd, (rangeStart + rangeEnd - dur) / 2));

  if (maxS < minS) {
    return [Math.max(dayStart, Math.min(dayEnd - dur, snap15((rangeStart + rangeEnd - dur) / 2)))];
  }

  const candidates: number[] = [];
  for (let s = minS; s <= maxS; s += 15) {
    candidates.push(s);
  }

  const ranked = candidates.sort((a, b) => {
    const tierDiff = overlapTier(classified, a, a + dur) - overlapTier(classified, b, b + dur);
    if (tierDiff !== 0) return tierDiff;
    const distDiff = Math.abs(a - idealMid) - Math.abs(b - idealMid);
    if (distDiff !== 0) return distDiff;
    return slotNeatness(a) - slotNeatness(b);
  });
  return pickDistinctTopSlots(ranked, 3);
}

export function analyzeWellbeing(
  doc: DayDoc,
  rawSettings?: Partial<WellbeingSettings>,
): WellbeingReport {
  const cfg = resolveWellbeingSettings(rawSettings);
  const dayStart = doc.startHour * 60;
  const dayEnd = (doc.endHour + 1) * 60;

  if (!cfg.enabled || doc.blocks.length === 0) {
    return {
      enabled: cfg.enabled,
      awakeStartMin: dayStart,
      awakeEndMin: dayEnd,
      issues: [],
    };
  }

  const classified = doc.blocks
    .filter((b) => b.endMin > dayStart && b.startMin < dayEnd)
    .map((block) => ({ block, kind: classifyBlock(block) }));

  const { startMin: awakeStart, endMin: awakeEnd } = computeAwakeWindow(doc, classified);
  const issues: WellbeingIssue[] = [];

  // 1. Continuous-work / break fatigue check across [awakeStart, awakeEnd]
  const points = new Set<number>([awakeStart, awakeEnd]);
  for (const { block } of classified) {
    if (block.startMin > awakeStart && block.startMin < awakeEnd) points.add(block.startMin);
    if (block.endMin > awakeStart && block.endMin < awakeEnd) points.add(block.endMin);
  }
  const sortedPts = [...points].sort((a, b) => a - b);

  type SliceType = 'rest_block' | 'work' | 'routine' | 'free';
  const slices: Array<{ startMin: number; endMin: number; type: SliceType }> = [];
  for (let i = 0; i < sortedPts.length - 1; i++) {
    const t0 = sortedPts[i];
    const t1 = sortedPts[i + 1];
    if (t1 <= t0) continue;
    const mid = (t0 + t1) / 2;
    const hasRest = classified.some(
      ({ block, kind }) =>
        (kind === 'break' || kind === 'food' || kind === 'sleep')
        && block.startMin <= mid
        && block.endMin >= mid,
    );
    const hasWork =
      !hasRest
      && classified.some(
        ({ block, kind }) => kind === 'work' && block.startMin <= mid && block.endMin >= mid,
      );
    const hasRoutine =
      !hasRest
      && !hasWork
      && classified.some(
        ({ block, kind }) => kind === 'routine' && block.startMin <= mid && block.endMin >= mid,
      );
    const type: SliceType = hasRest
      ? 'rest_block'
      : hasWork
        ? 'work'
        : hasRoutine
          ? 'routine'
          : 'free';
    const prev = slices[slices.length - 1];
    if (prev && prev.type === type && prev.endMin === t0) {
      prev.endMin = t1;
    } else {
      slices.push({ startMin: t0, endMin: t1, type });
    }
  }

  let workAccum = 0;
  let streakStart = -1;
  let streakEnd = -1;
  let pendingReset = false;

  const flushStreak = () => {
    if (workAccum > cfg.maxWorkStreakMin && streakStart >= 0 && streakEnd > streakStart) {
      const slots = chooseBreakSlots(
        classified,
        streakStart,
        streakEnd,
        cfg.maxWorkStreakMin,
        dayStart,
        dayEnd,
      );
      issues.push({
        id: `break:${streakStart}-${streakEnd}`,
        kind: 'break_needed',
        fixKind: 'break',
        startMin: streakStart,
        endMin: streakEnd,
        durationMin: workAccum,
        suggestedStartMin: slots[0],
        suggestedDurationMin: QUICK_FIX_DUR,
        candidateSlots: slots,
      });
    }
    workAccum = 0;
    streakStart = -1;
    streakEnd = -1;
    pendingReset = false;
  };

  for (const sl of slices) {
    const dur = sl.endMin - sl.startMin;
    if (sl.type === 'work') {
      if (pendingReset) {
        flushStreak();
      }
      if (streakStart < 0) streakStart = sl.startMin;
      streakEnd = sl.endMin;
      workAccum += dur;
    } else if (sl.type === 'rest_block') {
      if (workAccum > 0) pendingReset = true;
    } else if (sl.type === 'free') {
      if (workAccum > 0 && dur >= cfg.minBreakMin) {
        pendingReset = true;
      }
    }
    // 'routine' is neutral: neither adds workAccum nor triggers pendingReset
  }
  flushStreak();

  // 2. Hunger gaps + Mandatory Afternoon & Evening Snack checks
  const foodBlocks = classified
    .filter((c) => c.kind === 'food')
    .map((c) => ({
      block: c.block,
      norm: stripDiacriticsLower(c.block.label),
      startMin: Math.max(awakeStart, c.block.startMin),
      endMin: Math.min(awakeEnd, c.block.endMin),
    }))
    .filter((f) => f.endMin > f.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const mergedFood = mergeIntervals(
    foodBlocks.map((f) => ({ startMin: f.startMin, endMin: f.endMin })),
  );

  const lunchBlock =
    foodBlocks.find((f) => LUNCH_RE.test(f.norm))
    ?? foodBlocks.find((f) => f.startMin >= 11 * 60 && f.startMin <= 14 * 60 + 30);

  const dinnerBlock =
    foodBlocks.find((f) => f !== lunchBlock && DINNER_RE.test(f.norm))
    ?? foodBlocks.find(
      (f) => f !== lunchBlock && f.startMin >= 17 * 60 && f.startMin <= 20 * 60 + 30,
    );

  const coveredGapKeys = new Set<string>();
  const gapKey = (a: number, b: number) => `${a}-${b}`;

  if (cfg.requireAfternoonSnack) {
    const aftStart = lunchBlock ? lunchBlock.endMin : Math.max(awakeStart, 13 * 60);
    const aftEnd = dinnerBlock
      ? dinnerBlock.startMin
      : Math.min(awakeEnd, 18 * 60);
    if (aftEnd - aftStart >= 60) {
      const hasAfternoonSnack = foodBlocks.some(
        (f) =>
          f !== lunchBlock
          && f !== dinnerBlock
          && f.endMin > aftStart
          && f.startMin < aftEnd,
      );
      if (!hasAfternoonSnack) {
        coveredGapKeys.add(gapKey(aftStart, aftEnd));
        const slots = chooseSnackSlots(
          classified,
          aftStart,
          aftEnd,
          cfg.maxHungerGapMin,
          dayStart,
          dayEnd,
        );
        issues.push({
          id: `aft-snack:${aftStart}-${aftEnd}`,
          kind: 'missing_afternoon_snack',
          fixKind: 'snack',
          startMin: aftStart,
          endMin: aftEnd,
          durationMin: aftEnd - aftStart,
          suggestedStartMin: slots[0],
          suggestedDurationMin: QUICK_FIX_DUR,
          candidateSlots: slots,
        });
      }
    }
  }

  if (cfg.requireEveningSnack) {
    const eveStart = dinnerBlock ? dinnerBlock.endMin : Math.max(awakeStart, 19 * 60);
    // Prefer finishing evening snacks before Night routine ("Noční rutina") starts
    const nightRoutine = classified.find(
      ({ block, kind }) =>
        kind === 'routine'
        && block.startMin >= 20 * 60
        && NIGHT_ROUTINE_RE.test(stripDiacriticsLower(block.label)),
    );
    const eveEnd = awakeEnd;
    const hardMaxEnd = nightRoutine && nightRoutine.block.startMin > eveStart + 60
      ? Math.min(eveEnd, nightRoutine.block.startMin)
      : undefined;
    if (eveEnd - eveStart >= 150) {
      const hasEveningSnack = foodBlocks.some(
        (f) => f !== dinnerBlock && f.endMin > eveStart && f.startMin < eveEnd,
      );
      if (!hasEveningSnack) {
        coveredGapKeys.add(gapKey(eveStart, eveEnd));
        const slots = chooseSnackSlots(
          classified,
          eveStart,
          eveEnd,
          cfg.maxHungerGapMin,
          dayStart,
          dayEnd,
          hardMaxEnd,
        );
        issues.push({
          id: `eve-snack:${eveStart}-${eveEnd}`,
          kind: 'missing_evening_snack',
          fixKind: 'snack',
          startMin: eveStart,
          endMin: eveEnd,
          durationMin: eveEnd - eveStart,
          suggestedStartMin: slots[0],
          suggestedDurationMin: QUICK_FIX_DUR,
          candidateSlots: slots,
        });
      }
    }
  }

  const foodGaps: Interval[] = [];
  if (mergedFood.length === 0) {
    if (awakeEnd > awakeStart) {
      foodGaps.push({ startMin: awakeStart, endMin: awakeEnd });
    }
  } else {
    if (mergedFood[0].startMin > awakeStart) {
      foodGaps.push({ startMin: awakeStart, endMin: mergedFood[0].startMin });
    }
    for (let i = 0; i < mergedFood.length - 1; i++) {
      if (mergedFood[i + 1].startMin > mergedFood[i].endMin) {
        foodGaps.push({
          startMin: mergedFood[i].endMin,
          endMin: mergedFood[i + 1].startMin,
        });
      }
    }
    const last = mergedFood[mergedFood.length - 1];
    if (awakeEnd > last.endMin) {
      foodGaps.push({ startMin: last.endMin, endMin: awakeEnd });
    }
  }

  for (const g of foodGaps) {
    if (coveredGapKeys.has(gapKey(g.startMin, g.endMin))) continue;
    const gapDur = g.endMin - g.startMin;
    if (gapDur > cfg.maxHungerGapMin) {
      const slots = chooseSnackSlots(
        classified,
        g.startMin,
        g.endMin,
        cfg.maxHungerGapMin,
        dayStart,
        dayEnd,
      );
      issues.push({
        id: `hunger:${g.startMin}-${g.endMin}`,
        kind: 'hunger_gap',
        fixKind: 'snack',
        startMin: g.startMin,
        endMin: g.endMin,
        durationMin: gapDur,
        suggestedStartMin: slots[0],
        suggestedDurationMin: QUICK_FIX_DUR,
        candidateSlots: slots,
      });
    }
  }

  const dismissed = new Set(doc.dismissedWellbeingIds ?? []);
  const activeIssues = dismissed.size > 0 ? issues.filter((i) => !dismissed.has(i.id)) : issues;
  activeIssues.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  return {
    enabled: true,
    awakeStartMin: awakeStart,
    awakeEndMin: awakeEnd,
    issues: activeIssues,
  };
}

export function formatMinHHMM(min: number): string {
  const rounded = Math.round(min);
  const hh = Math.floor(rounded / 60);
  const mm = rounded % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatDurationHuman(min: number, lang: AppLanguage): string {
  const rounded = Math.round(min);
  if (rounded < 60) {
    return lang === 'cs' ? `${rounded} min` : `${rounded}m`;
  }
  const h = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (rem === 0) {
    return lang === 'cs' ? `${h} h` : `${h}h`;
  }
  if (rem === 30) {
    return lang === 'cs' ? `${h},5 h` : `${h}.5h`;
  }
  return lang === 'cs' ? `${h} h ${rem} min` : `${h}h ${rem}m`;
}
