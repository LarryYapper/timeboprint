import { CATEGORY } from '../../shared/defaults.ts';
import type { Block, BlockSource, DayDoc } from '../../shared/types.ts';
import { clamp, MIN_BLOCK, rangesOverlap, snapMinutes } from './time';
import { classifyBlock, stripDiacriticsLower } from './wellbeing';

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
  /** True when no free slot existed anywhere in the awake day. */
  unplaced?: boolean;
  /** True when an unplaced Todoist task was cleanly returned to the Todoist sidebar instead of overlapping. */
  unscheduledToSidebar?: boolean;
}

export interface WakeUpReplanOptions {
  /** When true, Todoist blocks that have zero free space in the entire awake day are returned to the sidebar instead of overlapping. */
  unscheduleOverflowTodoist?: boolean;
}

export interface WakeUpReplanResult {
  nextDoc: DayDoc;
  wakeMin: number;
  changes: WakeUpBlockChange[];
  overflowed: WakeUpBlockChange[];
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
  const unscheduleOverflowTodoist = Boolean(options?.unscheduleOverflowTodoist);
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

  // Preserve blocks intentionally scheduled in the evening (>= Večerní rutina, e.g. evening movie/snack)
  // so daytime overflow never steals their slots or falsely flags them as "couldn't fit before Večerní rutina".
  const eveningMovable = allMovable.filter((b) => b.startMin >= bedtimeBoundaryMin);
  const daytimeMovable = allMovable.filter((b) => b.startMin < bedtimeBoundaryMin);

  const occupiedEvening: Interval[] = [];
  for (const b of eveningMovable) {
    updatedById.set(b.id, b);
    occupiedEvening.push({ startMin: b.startMin, endMin: b.endMin });
  }

  const placedDaytime: Interval[] = [];

  for (const b of daytimeMovable) {
    const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
    const occupied = [...occupiedFixed, ...placedDaytime];

    // 1. Keep in its original slot if still after morning and collision-free
    if (b.startMin >= afterMorningMin && !overlapsAny(b.startMin, b.endMin, occupied)) {
      updatedById.set(b.id, b);
      placedDaytime.push({ startMin: b.startMin, endMin: b.endMin });
      continue;
    }

    // 2. Earliest chronological slot before Večerní rutina
    const earliestStart = Math.max(b.startMin, afterMorningMin);
    const preBedtime = findEarliestSlot(earliestStart, dur, bedtimeBoundaryMin, occupied);
    if (preBedtime != null) {
      const nextBlock = { ...b, startMin: preBedtime, endMin: preBedtime + dur };
      updatedById.set(b.id, nextBlock);
      placedDaytime.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
      continue;
    }

    // 3. Backfill any earlier daytime gap before overflowing to evening
    if (earliestStart > afterMorningMin) {
      const earlierGap = findEarliestSlot(afterMorningMin, dur, bedtimeBoundaryMin, occupied);
      if (earlierGap != null) {
        const nextBlock = { ...b, startMin: earlierGap, endMin: earlierGap + dur };
        updatedById.set(b.id, nextBlock);
        placedDaytime.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
        continue;
      }
    }

    // 4. Try genuinely free evening space (avoiding Večerní rutina, Noční rutina, Spánek, and evening movies)
    const eveningOccupied = [...occupied, ...occupiedEvening];
    const freeEvening = findEarliestSlot(bedtimeBoundaryMin, dur, awakeDayEnd, eveningOccupied);
    if (freeEvening != null) {
      const nextBlock = { ...b, startMin: freeEvening, endMin: freeEvening + dur };
      updatedById.set(b.id, nextBlock);
      placedDaytime.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
      overflowedIds.add(b.id);
      continue;
    }

    // 5. Truly zero free space left in the awake day: NEVER pile on top of Spánek / Noční rutina!
    overflowedIds.add(b.id);
    unplacedIds.add(b.id);
    if (unscheduleOverflowTodoist && b.source === 'todoist' && b.sourceId) {
      removedIds.add(b.id);
    } else {
      // Keep original position untouched if >= afterMorningMin; otherwise keep as-is without clobbering sleep
      updatedById.set(b.id, b);
    }
  }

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
        ...(isRemoved ? { unscheduledToSidebar: true } : {}),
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
  };
}
