import { CATEGORY } from '../../shared/defaults.ts';
import type { Block, BlockSource, DayDoc } from '../../shared/types.ts';
import { clamp, MIN_BLOCK, rangesOverlap, snapMinutes } from './time';
import { classifyBlock, stripDiacriticsLower } from './wellbeing';

export type WakeUpBlockAction = 'keep' | 'tomorrow' | 'unschedule';

export type WakeUpTriageReason =
  | 'pinned'
  | 'high_priority'
  | 'recurring'
  | 'quick_win'
  | 'media'
  | 'break_or_snack'
  | 'normal'
  | 'low_priority_cut'
  | 'heavy_low_priority_cut'
  | 'media_skipped'
  | 'user_cut'
  | 'no_fit';

export interface WakeUpTriageItem {
  blockId: string;
  label: string;
  source: BlockSource;
  sourceId?: string;
  priority?: 1 | 2 | 3 | 4;
  isRecurring?: boolean;
  isMedia: boolean;
  isBreakOrMeal: boolean;
  durationMin: number;
  oldStartMin: number;
  oldEndMin: number;
  newStartMin: number | null;
  newEndMin: number | null;
  importanceScore: number;
  reason: WakeUpTriageReason;
  action: WakeUpBlockAction;
  recommendedAction: WakeUpBlockAction;
  overridden?: boolean;
  spilledToEvening?: boolean;
}

export interface WakeUpBlockChange {
  blockId: string;
  label: string;
  source: BlockSource;
  sourceId?: string;
  oldStartMin: number;
  oldEndMin: number;
  newStartMin: number;
  newEndMin: number;
  halved?: boolean;
  overflowed?: boolean;
  /** True when no free slot existed anywhere before Večerní rutina. */
  unplaced?: boolean;
  /** True when an unplaced Todoist/manual block was removed from today's grid and returned to sidebar. */
  unscheduledToSidebar?: boolean;
  /** True when a cut block was deferred to Tomorrow (Zítra). */
  deferredToTomorrow?: boolean;
  /** Effective triage action applied to this block. */
  triageAction?: WakeUpBlockAction;
}

export interface WakeUpCapacitySummary {
  daytimeAvailableMin: number;
  daytimeRequestedMin: number;
  keptMin: number;
  cutMin: number;
  deficitMin: number;
  daytimeMediaMin: number;
}

export interface WakeUpReplanOptions {
  /** Per-block explicit user overrides from the interactive triage UI. */
  overrides?: Record<string, WakeUpBlockAction>;
  /** When true, daytime TV/media blocks before Večerní rutina are trimmed to recover work time. */
  skipDaytimeMedia?: boolean;
  /** When true, weeded-out blocks (action === 'tomorrow' | 'unschedule') are removed from nextDoc.blocks. */
  applyTriageCuts?: boolean;
  /** Legacy alias for applyTriageCuts (kept for backward compatibility). */
  unscheduleOverflowTodoist?: boolean;
}

export interface WakeUpReplanResult {
  nextDoc: DayDoc;
  wakeMin: number;
  changes: WakeUpBlockChange[];
  overflowed: WakeUpBlockChange[];
  triage: WakeUpTriageItem[];
  capacity: WakeUpCapacitySummary;
  /** Blocks cut with action === 'tomorrow' (Todoist tasks to defer + manual blocks to move to tomorrow). */
  deferredBlocks: Block[];
  /** Blocks cut with action === 'unschedule' (Todoist tasks to unschedule back to sidebar). */
  unscheduledBlocks: Block[];
}

interface Interval {
  startMin: number;
  endMin: number;
}

const MORNING_ROUTINE_RE = /\b(ranni|morning)\b/;
const BREAKFAST_RE = /\b(snidan\w*|breakfast)\b/;
const LUNCH_RE = /\b(obed|obedv\w*|lunch)\b/;
const DINNER_RE = /\b(vecer[ei]|dinner|supper)\b/;
const MIN_BREAKFAST_TO_LUNCH_GAP = 120;
const REPLAN_STEP = 15;

export function defaultWakeUpMinutes(now = new Date()): number {
  return clamp(snapMinutes(now.getHours() * 60 + now.getMinutes(), REPLAN_STEP), 0, 1425);
}

function isMediaBlock(b: Block): boolean {
  const sid = b.sourceId ?? '';
  return sid.startsWith('tv:') || sid.startsWith('movie:') || sid.startsWith('book:');
}

function isBreakOrSnackBlock(b: Block): boolean {
  const kind = classifyBlock(b);
  return kind === 'break' || kind === 'food';
}

function overlapsAny(startMin: number, endMin: number, occupied: Interval[]): boolean {
  for (const item of occupied) {
    if (rangesOverlap(startMin, endMin, item.startMin, item.endMin)) {
      return true;
    }
  }
  return false;
}

function findEarliestSlot(
  startFrom: number,
  durMin: number,
  limitEnd: number,
  occupied: Interval[],
): number | null {
  // Pass 1: prefer clean 15-minute aligned slots
  const first15 = Math.ceil(startFrom / REPLAN_STEP) * REPLAN_STEP;
  for (let t = first15; t + durMin <= limitEnd; t += REPLAN_STEP) {
    if (!overlapsAny(t, t + durMin, occupied)) {
      return t;
    }
  }
  // Pass 2: fall back to 7.5-minute slots (e.g. right after a 22.5-min TV episode)
  const firstHalf = Math.ceil(startFrom / MIN_BLOCK) * MIN_BLOCK;
  for (let t = firstHalf; t + durMin <= limitEnd; t += MIN_BLOCK) {
    if (!overlapsAny(t, t + durMin, occupied)) {
      return t;
    }
  }
  return null;
}

function computeFreeMinutes(rangeStart: number, rangeEnd: number, occupied: Interval[]): number {
  if (rangeEnd <= rangeStart) return 0;
  const clipped = occupied
    .map((iv) => ({
      startMin: Math.max(rangeStart, iv.startMin),
      endMin: Math.min(rangeEnd, iv.endMin),
    }))
    .filter((iv) => iv.endMin > iv.startMin)
    .sort((a, b) => a.startMin - b.startMin);

  let busy = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const iv of clipped) {
    if (curStart < 0) {
      curStart = iv.startMin;
      curEnd = iv.endMin;
    } else if (iv.startMin <= curEnd) {
      curEnd = Math.max(curEnd, iv.endMin);
    } else {
      busy += curEnd - curStart;
      curStart = iv.startMin;
      curEnd = iv.endMin;
    }
  }
  if (curStart >= 0) busy += curEnd - curStart;
  return Math.max(0, Math.round((rangeEnd - rangeStart - busy) * 10) / 10);
}

/**
 * Ranks how important a daytime movable block is to preserve on a shortened day.
 * Higher score = kept first; lower score = weeded out first (e.g. heavy P4 tasks cut before P1/P2 or quick wins).
 */
export function computeImportanceScore(
  b: Block,
  opts: { skipDaytimeMedia?: boolean } = {},
): { score: number; keepReason: WakeUpTriageReason } {
  const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
  const media = isMediaBlock(b);
  const breakOrSnack = isBreakOrSnackBlock(b);

  if (media) {
    return {
      score: opts.skipDaytimeMedia ? -500 : 320 + (1440 - b.startMin) * 0.001,
      keepReason: 'media',
    };
  }

  let score = 0;
  let keepReason: WakeUpTriageReason = 'normal';

  if (b.priority === 1) {
    score += 600;
    keepReason = 'high_priority';
  } else if (b.priority === 2) {
    score += 450;
    keepReason = 'high_priority';
  } else if (b.priority === 3) {
    score += 240;
  } else if (breakOrSnack) {
    score += 170;
    keepReason = 'break_or_snack';
  } else if (b.source === 'manual') {
    score += 120;
  } else {
    // P4 or unprioritized Todoist task
    score += 80;
  }

  if (b.isRecurring) {
    score += 90;
    if (keepReason === 'normal') keepReason = 'recurring';
  }

  // Favor quick wins; penalize heavy low/normal-priority blocks (never penalize P1/P2)
  if (dur <= 22.5) {
    score += 40;
    if (keepReason === 'normal') keepReason = 'quick_win';
  } else if (dur <= 30) {
    score += 18;
  } else if (dur >= 60 && b.priority !== 1 && b.priority !== 2) {
    const heavyPenalty = Math.min(65, Math.round((dur - 30) / 15) * 12);
    score -= heavyPenalty;
  }

  // Gentle chronological tie-breaker
  score += (1440 - b.startMin) * 0.001;
  return { score: Math.round(score * 1000) / 1000, keepReason };
}

function defaultCutActionFor(b: Block): WakeUpBlockAction {
  if (isMediaBlock(b) || isBreakOrSnackBlock(b)) return 'unschedule';
  if (b.isRecurring) return 'unschedule';
  return 'tomorrow';
}

function packSubsetOrdered(
  ordered: Block[],
  afterMorningMin: number,
  bedtimeBoundaryMin: number,
  occupiedFixed: Interval[],
): { placed: Map<string, Block>; failed: Block[] } {
  const placed = new Map<string, Block>();
  const placedIntervals: Interval[] = [];
  const failed: Block[] = [];

  for (const b of ordered) {
    const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
    const occupied = [...occupiedFixed, ...placedIntervals];

    // 1. Keep in its original slot if still after morning, before bedtime, and collision-free
    if (
      b.startMin >= afterMorningMin
      && b.endMin <= bedtimeBoundaryMin
      && !overlapsAny(b.startMin, b.endMin, occupied)
    ) {
      placed.set(b.id, b);
      placedIntervals.push({ startMin: b.startMin, endMin: b.endMin });
      continue;
    }

    // 2. Earliest chronological slot before Večerní rutina
    const earliestStart = Math.max(b.startMin, afterMorningMin);
    const chronoSlot = findEarliestSlot(earliestStart, dur, bedtimeBoundaryMin, occupied);
    if (chronoSlot != null) {
      const nextBlock = { ...b, startMin: chronoSlot, endMin: chronoSlot + dur };
      placed.set(b.id, nextBlock);
      placedIntervals.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
      continue;
    }

    // 3. Backfill any earlier daytime gap before rejecting
    if (earliestStart > afterMorningMin) {
      const earlierGap = findEarliestSlot(afterMorningMin, dur, bedtimeBoundaryMin, occupied);
      if (earlierGap != null) {
        const nextBlock = { ...b, startMin: earlierGap, endMin: earlierGap + dur };
        placed.set(b.id, nextBlock);
        placedIntervals.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
        continue;
      }
    }

    failed.push(b);
  }

  return { placed, failed };
}

/**
 * Packs a subset of blocks cleanly into [afterMorningMin, bedtimeBoundaryMin]:
 * prefers natural chronological order, and falls back to Longest-First (First-Fit Decreasing)
 * if fragmentation causes chronological order to drop a block that actually fits.
 */
function packSubsetChronologically(
  blocks: Block[],
  afterMorningMin: number,
  bedtimeBoundaryMin: number,
  occupiedFixed: Interval[],
): { placed: Map<string, Block>; failed: Block[] } {
  const chrono = [...blocks].sort(
    (a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.id.localeCompare(b.id),
  );
  const chronoResult = packSubsetOrdered(chrono, afterMorningMin, bedtimeBoundaryMin, occupiedFixed);
  if (chronoResult.failed.length === 0) return chronoResult;

  const longestFirst = [...blocks].sort(
    (a, b) =>
      (b.endMin - b.startMin) - (a.endMin - a.startMin)
      || a.startMin - b.startMin
      || a.id.localeCompare(b.id),
  );
  const ffdResult = packSubsetOrdered(longestFirst, afterMorningMin, bedtimeBoundaryMin, occupiedFixed);
  return ffdResult.failed.length < chronoResult.failed.length ? ffdResult : chronoResult;
}

function pickMorningBlocks(blocks: Block[]): {
  morningSleep: Block | undefined;
  morningRoutine: Block | undefined;
  breakfast: Block | undefined;
  lunch: Block | undefined;
} {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const usedIds = new Set<string>();

  const morningSleep = sorted.find(
    (b) => !usedIds.has(b.id) && classifyBlock(b) === 'sleep' && b.startMin < 12 * 60,
  );
  if (morningSleep) usedIds.add(morningSleep.id);

  const morningRoutine = sorted.find((b) => {
    if (usedIds.has(b.id) || b.source !== 'skeleton') return false;
    const norm = stripDiacriticsLower(b.label);
    return (
      MORNING_ROUTINE_RE.test(norm)
      || (b.color.toLowerCase() === CATEGORY.routineRed.toLowerCase() && b.startMin < 12 * 60)
    );
  });
  if (morningRoutine) usedIds.add(morningRoutine.id);

  const breakfast = sorted.find(
    (b) =>
      !usedIds.has(b.id)
      && classifyBlock(b) === 'food'
      && BREAKFAST_RE.test(stripDiacriticsLower(b.label)),
  );
  if (breakfast) usedIds.add(breakfast.id);

  const lunch = sorted.find(
    (b) =>
      !usedIds.has(b.id)
      && classifyBlock(b) === 'food'
      && LUNCH_RE.test(stripDiacriticsLower(b.label)),
  );

  return { morningSleep, morningRoutine, breakfast, lunch };
}

export function replanWakeUp(
  doc: DayDoc,
  wakeMin: number,
  options?: WakeUpReplanOptions,
): WakeUpReplanResult {
  const overrides = options?.overrides ?? {};
  const skipDaytimeMedia = Boolean(options?.skipDaytimeMedia);
  const applyTriageCuts = Boolean(options?.applyTriageCuts || options?.unscheduleOverflowTodoist);

  const dayStart = doc.startHour * 60;
  const dayEnd = (doc.endHour + 1) * 60;
  const snappedWake = clamp(
    snapMinutes(wakeMin, REPLAN_STEP),
    dayStart,
    Math.max(dayStart, dayEnd - 30),
  );

  const { morningSleep, morningRoutine, breakfast, lunch } = pickMorningBlocks(doc.blocks);
  const specialIds = new Set<string>();
  if (morningSleep) specialIds.add(morningSleep.id);
  if (morningRoutine) specialIds.add(morningRoutine.id);
  if (breakfast) specialIds.add(breakfast.id);
  if (lunch) specialIds.add(lunch.id);

  const fixedAnchors = doc.blocks.filter(
    (b) => b.source === 'calendar' || (b.source === 'skeleton' && !specialIds.has(b.id)),
  );

  const dinner = [...fixedAnchors]
    .sort((a, b) => a.startMin - b.startMin)
    .find((b) => classifyBlock(b) === 'food' && DINNER_RE.test(stripDiacriticsLower(b.label)));

  const eveningBoundaries = fixedAnchors
    .filter((b) => b.source === 'skeleton' && b.startMin >= 18 * 60 && b.id !== dinner?.id)
    .map((b) => b.startMin);
  const bedtimeBoundaryMin =
    eveningBoundaries.length > 0 ? Math.min(...eveningBoundaries) : dayEnd;

  const nightSleep = fixedAnchors
    .filter((b) => classifyBlock(b) === 'sleep' && b.startMin >= 20 * 60)
    .sort((a, b) => a.startMin - b.startMin)[0];
  const awakeDayEnd = nightSleep ? nightSleep.startMin : dayEnd;

  const updatedById = new Map<string, Block>();
  const removedIds = new Set<string>();
  const halvedIds = new Set<string>();
  const overflowedIds = new Set<string>();
  const unplacedIds = new Set<string>();
  const deferredIds = new Set<string>();
  const unscheduledIds = new Set<string>();

  if (morningSleep) {
    const newEnd = snappedWake > morningSleep.startMin ? Math.min(snappedWake, dayEnd) : morningSleep.endMin;
    updatedById.set(morningSleep.id, { ...morningSleep, endMin: newEnd });
  }

  let cursor = snappedWake;

  if (morningRoutine) {
    const origDur = Math.max(REPLAN_STEP, morningRoutine.endMin - morningRoutine.startMin);
    const halfDur = Math.max(REPLAN_STEP, Math.floor(origDur / 2 / REPLAN_STEP) * REPLAN_STEP);
    const startMin = clamp(cursor, dayStart, Math.max(dayStart, dayEnd - halfDur));
    const endMin = Math.min(dayEnd, startMin + halfDur);
    updatedById.set(morningRoutine.id, { ...morningRoutine, startMin, endMin });
    halvedIds.add(morningRoutine.id);
    cursor = endMin;
  }

  if (breakfast) {
    const dur = Math.max(REPLAN_STEP, breakfast.endMin - breakfast.startMin);
    const startMin = clamp(cursor, dayStart, Math.max(dayStart, dayEnd - dur));
    const endMin = Math.min(dayEnd, startMin + dur);
    updatedById.set(breakfast.id, { ...breakfast, startMin, endMin });
    cursor = endMin;
  }

  const afterMorningMin = cursor;

  const anchorIntervals: Interval[] = fixedAnchors.map((b) => ({
    startMin: b.startMin,
    endMin: b.endMin,
  }));

  if (lunch) {
    const dur = Math.max(REPLAN_STEP, lunch.endMin - lunch.startMin);
    let lunchStart = lunch.startMin;
    let lunchEnd = lunch.endMin;
    if (afterMorningMin > lunch.startMin - MIN_BREAKFAST_TO_LUNCH_GAP) {
      const minLunchStart = Math.max(lunch.startMin, afterMorningMin + MIN_BREAKFAST_TO_LUNCH_GAP);
      const preDinnerLimit = dinner ? dinner.startMin : dayEnd;
      const found =
        findEarliestSlot(minLunchStart, dur, preDinnerLimit, anchorIntervals)
        ?? findEarliestSlot(minLunchStart, dur, awakeDayEnd, anchorIntervals);
      if (found != null) {
        lunchStart = found;
        lunchEnd = found + dur;
      } else {
        lunchStart = clamp(minLunchStart, afterMorningMin, Math.max(afterMorningMin, awakeDayEnd - dur));
        lunchEnd = Math.min(awakeDayEnd, lunchStart + dur);
      }
    }
    updatedById.set(lunch.id, { ...lunch, startMin: lunchStart, endMin: lunchEnd });
  }

  for (const anchor of fixedAnchors) {
    updatedById.set(anchor.id, anchor);
  }

  const occupiedFixed: Interval[] = [...anchorIntervals];
  if (morningSleep) {
    const b = updatedById.get(morningSleep.id)!;
    occupiedFixed.push({ startMin: b.startMin, endMin: b.endMin });
  }
  if (morningRoutine) {
    const b = updatedById.get(morningRoutine.id)!;
    occupiedFixed.push({ startMin: b.startMin, endMin: b.endMin });
  }
  if (breakfast) {
    const b = updatedById.get(breakfast.id)!;
    occupiedFixed.push({ startMin: b.startMin, endMin: b.endMin });
  }
  if (lunch) {
    const b = updatedById.get(lunch.id)!;
    occupiedFixed.push({ startMin: b.startMin, endMin: b.endMin });
  }

  const allMovable = doc.blocks
    .filter((b) => !specialIds.has(b.id) && b.source !== 'calendar' && b.source !== 'skeleton')
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.id.localeCompare(b.id));

  // Protect blocks intentionally scheduled in the evening (>= Večerní rutina, e.g. evening movie/snack)
  const eveningMovable = allMovable.filter((b) => b.startMin >= bedtimeBoundaryMin);
  const daytimeMovable = allMovable.filter((b) => b.startMin < bedtimeBoundaryMin);

  const occupiedEvening: Interval[] = [];
  for (const b of eveningMovable) {
    updatedById.set(b.id, b);
    occupiedEvening.push({ startMin: b.startMin, endMin: b.endMin });
  }

  // Compute capacity stats for the daytime window
  const daytimeAvailableMin = computeFreeMinutes(afterMorningMin, bedtimeBoundaryMin, occupiedFixed);
  const daytimeRequestedMin = daytimeMovable.reduce((sum, b) => sum + Math.max(MIN_BLOCK, b.endMin - b.startMin), 0);
  const daytimeMediaMin = daytimeMovable
    .filter((b) => isMediaBlock(b))
    .reduce((sum, b) => sum + Math.max(MIN_BLOCK, b.endMin - b.startMin), 0);

  // Score every daytime block once
  const scoreMap = new Map<string, { score: number; keepReason: WakeUpTriageReason }>();
  for (const b of daytimeMovable) {
    scoreMap.set(b.id, computeImportanceScore(b, { skipDaytimeMedia }));
  }

  // Partition daytime movable blocks according to explicit overrides & skipDaytimeMedia
  const pinnedBlocks: Block[] = [];
  const autoCandidates: Block[] = [];
  const cutDecision = new Map<string, { action: WakeUpBlockAction; reason: WakeUpTriageReason; overridden: boolean }>();

  for (const b of daytimeMovable) {
    const ov = overrides[b.id];
    if (ov === 'keep') {
      pinnedBlocks.push(b);
      continue;
    }
    if (ov === 'tomorrow' || ov === 'unschedule') {
      cutDecision.set(b.id, { action: ov, reason: 'user_cut', overridden: true });
      continue;
    }
    if (skipDaytimeMedia && isMediaBlock(b)) {
      cutDecision.set(b.id, { action: 'unschedule', reason: 'media_skipped', overridden: false });
      continue;
    }
    autoCandidates.push(b);
  }

  // Priority-first selection: highest importanceScore gets first dibs on daytime capacity!
  autoCandidates.sort((a, b) => {
    const sa = scoreMap.get(a.id)!.score;
    const sb = scoreMap.get(b.id)!.score;
    if (sb !== sa) return sb - sa;
    return a.startMin - b.startMin || a.id.localeCompare(b.id);
  });

  // Start with user-pinned blocks; pack them first so user's explicit "Keep" overrides always win
  const selectedDaytime: Block[] = [...pinnedBlocks];
  let bestPack = packSubsetChronologically(selectedDaytime, afterMorningMin, bedtimeBoundaryMin, occupiedFixed);

  for (const cand of autoCandidates) {
    const trial = [...selectedDaytime, cand];
    const pack = packSubsetChronologically(trial, afterMorningMin, bedtimeBoundaryMin, occupiedFixed);
    // Accept cand only if adding it doesn't introduce any new packing failure
    if (pack.failed.length <= bestPack.failed.length) {
      selectedDaytime.push(cand);
      bestPack = pack;
    } else {
      const dur = Math.max(MIN_BLOCK, cand.endMin - cand.startMin);
      const cutReason: WakeUpTriageReason =
        dur >= 60 && (cand.priority === 4 || cand.priority === undefined)
          ? 'heavy_low_priority_cut'
          : 'low_priority_cut';
      cutDecision.set(cand.id, {
        action: defaultCutActionFor(cand),
        reason: cutReason,
        overridden: false,
      });
    }
  }

  // Commit successfully packed daytime blocks
  const placedDaytimeIntervals: Interval[] = [];
  for (const [id, placedBlock] of bestPack.placed.entries()) {
    updatedById.set(id, placedBlock);
    placedDaytimeIntervals.push({ startMin: placedBlock.startMin, endMin: placedBlock.endMin });
  }

  // Any pinned blocks that didn't fit before Večerní rutina try genuinely free evening space before Spánek
  const spilledEveningIds = new Set<string>();
  for (const failedPinned of bestPack.failed) {
    const dur = Math.max(MIN_BLOCK, failedPinned.endMin - failedPinned.startMin);
    const eveningOccupied = [...occupiedFixed, ...placedDaytimeIntervals, ...occupiedEvening];
    const freeEvening = findEarliestSlot(bedtimeBoundaryMin, dur, awakeDayEnd, eveningOccupied);
    if (freeEvening != null) {
      const nextBlock = { ...failedPinned, startMin: freeEvening, endMin: freeEvening + dur };
      updatedById.set(failedPinned.id, nextBlock);
      placedDaytimeIntervals.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
      spilledEveningIds.add(failedPinned.id);
      overflowedIds.add(failedPinned.id);
    } else {
      // Cannot fit even in evening: keep original time untouched rather than piling on Spánek
      updatedById.set(failedPinned.id, failedPinned);
      overflowedIds.add(failedPinned.id);
      unplacedIds.add(failedPinned.id);
    }
  }

  // Handle weeded-out blocks
  const deferredBlocks: Block[] = [];
  const unscheduledBlocks: Block[] = [];

  for (const b of daytimeMovable) {
    const cut = cutDecision.get(b.id);
    if (!cut) continue;

    overflowedIds.add(b.id);
    unplacedIds.add(b.id);

    if (applyTriageCuts) {
      removedIds.add(b.id);
      if (cut.action === 'tomorrow') {
        deferredIds.add(b.id);
        deferredBlocks.push(b);
      } else {
        unscheduledIds.add(b.id);
        unscheduledBlocks.push(b);
      }
    } else {
      // Legacy non-destructive call (e.g. unit test without applyTriageCuts): try free evening slot if one exists, else keep untouched
      const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
      const eveningOccupied = [...occupiedFixed, ...placedDaytimeIntervals, ...occupiedEvening];
      const freeEvening = findEarliestSlot(bedtimeBoundaryMin, dur, awakeDayEnd, eveningOccupied);
      if (freeEvening != null) {
        const nextBlock = { ...b, startMin: freeEvening, endMin: freeEvening + dur };
        updatedById.set(b.id, nextBlock);
        placedDaytimeIntervals.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
        spilledEveningIds.add(b.id);
      } else {
        updatedById.set(b.id, b);
      }
    }
  }

  // Build interactive triage list (cut items first, then kept items in chronological order)
  const triage: WakeUpTriageItem[] = daytimeMovable.map((b) => {
    const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
    const meta = scoreMap.get(b.id)!;
    const cut = cutDecision.get(b.id);
    const ov = overrides[b.id];
    const placed = updatedById.get(b.id);
    const isPinned = ov === 'keep';

    const action: WakeUpBlockAction = cut ? cut.action : 'keep';
    const recommendedAction: WakeUpBlockAction = cut && !cut.overridden ? cut.action : 'keep';
    const reason: WakeUpTriageReason = cut
      ? cut.reason
      : isPinned
        ? 'pinned'
        : unplacedIds.has(b.id)
          ? 'no_fit'
          : meta.keepReason;

    return {
      blockId: b.id,
      label: b.label,
      source: b.source,
      ...(b.sourceId ? { sourceId: b.sourceId } : {}),
      ...(b.priority !== undefined ? { priority: b.priority } : {}),
      ...(b.isRecurring ? { isRecurring: true } : {}),
      isMedia: isMediaBlock(b),
      isBreakOrMeal: isBreakOrSnackBlock(b),
      durationMin: dur,
      oldStartMin: b.startMin,
      oldEndMin: b.endMin,
      newStartMin: removedIds.has(b.id) ? null : (placed?.startMin ?? b.startMin),
      newEndMin: removedIds.has(b.id) ? null : (placed?.endMin ?? b.endMin),
      importanceScore: meta.score,
      reason,
      action,
      recommendedAction,
      ...(ov !== undefined ? { overridden: true } : {}),
      ...(spilledEveningIds.has(b.id) ? { spilledToEvening: true } : {}),
    };
  });

  const keptMin = triage
    .filter((item) => item.action === 'keep')
    .reduce((sum, item) => sum + item.durationMin, 0);
  const cutMin = triage
    .filter((item) => item.action !== 'keep')
    .reduce((sum, item) => sum + item.durationMin, 0);

  const nextBlocks = doc.blocks
    .filter((b) => !removedIds.has(b.id))
    .map((b) => updatedById.get(b.id) ?? b);

  const changes: WakeUpBlockChange[] = [];
  const overflowed: WakeUpBlockChange[] = [];

  for (const oldB of doc.blocks) {
    const isRemoved = removedIds.has(oldB.id);
    const newB = isRemoved ? oldB : (updatedById.get(oldB.id) ?? oldB);
    const isHalved = halvedIds.has(oldB.id);
    const isOverflowed = overflowedIds.has(oldB.id);
    const isUnplaced = unplacedIds.has(oldB.id);
    const isDeferred = deferredIds.has(oldB.id);
    const isUnscheduled = unscheduledIds.has(oldB.id);
    const triageAction: WakeUpBlockAction = isDeferred
      ? 'tomorrow'
      : isUnscheduled
        ? 'unschedule'
        : 'keep';

    if (isRemoved || isOverflowed || oldB.startMin !== newB.startMin || oldB.endMin !== newB.endMin) {
      const change: WakeUpBlockChange = {
        blockId: oldB.id,
        label: oldB.label,
        source: oldB.source,
        ...(oldB.sourceId ? { sourceId: oldB.sourceId } : {}),
        oldStartMin: oldB.startMin,
        oldEndMin: oldB.endMin,
        newStartMin: newB.startMin,
        newEndMin: newB.endMin,
        ...(isHalved ? { halved: true } : {}),
        ...(isOverflowed ? { overflowed: true } : {}),
        ...(isUnplaced ? { unplaced: true } : {}),
        ...(isUnscheduled ? { unscheduledToSidebar: true } : {}),
        ...(isDeferred ? { deferredToTomorrow: true } : {}),
        triageAction,
      };
      changes.push(change);
      if (isOverflowed) overflowed.push(change);
    }
  }

  return {
    nextDoc: { ...doc, blocks: nextBlocks },
    wakeMin: snappedWake,
    changes,
    overflowed,
    triage,
    capacity: {
      daytimeAvailableMin,
      daytimeRequestedMin,
      keptMin,
      cutMin,
      deficitMin: Math.max(0, daytimeRequestedMin - daytimeAvailableMin),
      daytimeMediaMin,
    },
    deferredBlocks,
    unscheduledBlocks,
  };
}
