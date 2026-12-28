import { CATEGORY } from '../../shared/defaults.ts';
import type { Block, BlockSource, DayDoc } from '../../shared/types.ts';
import { clamp, MIN_BLOCK, rangesOverlap, snapMinutes } from './time';
import { classifyBlock, stripDiacriticsLower } from './wellbeing';

export interface WakeUpBlockChange {
  blockId: string;
  label: string;
  source: BlockSource;
  oldStartMin: number;
  oldEndMin: number;
  newStartMin: number;
  newEndMin: number;
  halved?: boolean;
  overflowed?: boolean;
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
  const first = snapMinutes(startFrom, REPLAN_STEP);
  for (let t = first; t + durMin <= limitEnd; t += REPLAN_STEP) {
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

export function replanWakeUp(doc: DayDoc, wakeMin: number): WakeUpReplanResult {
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

  const updatedById = new Map<string, Block>();
  const halvedIds = new Set<string>();
  const overflowedIds = new Set<string>();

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
        ?? findEarliestSlot(minLunchStart, dur, dayEnd, anchorIntervals);
      if (found != null) {
        lunchStart = found;
        lunchEnd = found + dur;
      } else {
        lunchStart = clamp(minLunchStart, afterMorningMin, Math.max(afterMorningMin, dayEnd - dur));
        lunchEnd = Math.min(dayEnd, lunchStart + dur);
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

  const movable = doc.blocks
    .filter((b) => !specialIds.has(b.id) && b.source !== 'calendar' && b.source !== 'skeleton')
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.id.localeCompare(b.id));

  const placedMovable: Interval[] = [];

  for (const b of movable) {
    const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
    const occupied = [...occupiedFixed, ...placedMovable];

    if (b.startMin >= afterMorningMin && !overlapsAny(b.startMin, b.endMin, occupied)) {
      updatedById.set(b.id, b);
      placedMovable.push({ startMin: b.startMin, endMin: b.endMin });
      continue;
    }

    const earliestStart = Math.max(b.startMin, afterMorningMin);
    const preBedtime = findEarliestSlot(earliestStart, dur, bedtimeBoundaryMin, occupied);
    if (preBedtime != null) {
      const nextBlock = { ...b, startMin: preBedtime, endMin: preBedtime + dur };
      updatedById.set(b.id, nextBlock);
      placedMovable.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
      continue;
    }

    const lateSlot = findEarliestSlot(earliestStart, dur, dayEnd, occupied);
    if (lateSlot != null) {
      const nextBlock = { ...b, startMin: lateSlot, endMin: lateSlot + dur };
      updatedById.set(b.id, nextBlock);
      placedMovable.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
      overflowedIds.add(b.id);
      continue;
    }

    const lastPlacedEnd = placedMovable.reduce((max, item) => Math.max(max, item.endMin), afterMorningMin);
    const fallbackStart = clamp(
      Math.max(earliestStart, lastPlacedEnd),
      afterMorningMin,
      Math.max(afterMorningMin, dayEnd - dur),
    );
    const nextBlock = { ...b, startMin: fallbackStart, endMin: Math.min(dayEnd, fallbackStart + dur) };
    updatedById.set(b.id, nextBlock);
    placedMovable.push({ startMin: nextBlock.startMin, endMin: nextBlock.endMin });
    overflowedIds.add(b.id);
  }

  const nextBlocks = doc.blocks.map((b) => updatedById.get(b.id) ?? b);
  const changes: WakeUpBlockChange[] = [];
  const overflowed: WakeUpBlockChange[] = [];

  for (let i = 0; i < doc.blocks.length; i++) {
    const oldB = doc.blocks[i];
    const newB = nextBlocks[i];
    const isHalved = halvedIds.has(newB.id);
    const isOverflowed = overflowedIds.has(newB.id);
    if (oldB.startMin !== newB.startMin || oldB.endMin !== newB.endMin) {
      const change: WakeUpBlockChange = {
        blockId: newB.id,
        label: newB.label,
        source: newB.source,
        oldStartMin: oldB.startMin,
        oldEndMin: oldB.endMin,
        newStartMin: newB.startMin,
        newEndMin: newB.endMin,
        ...(isHalved ? { halved: true } : {}),
        ...(isOverflowed ? { overflowed: true } : {}),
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
