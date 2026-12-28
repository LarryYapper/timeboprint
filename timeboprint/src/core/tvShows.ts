import {
  getShowTimeSlotsForWeekday,
  isoWeekdayFromDate,
  posterUrlForPath,
  resolveShowTitle,
} from '../../shared/date.ts';
import type {
  AppLanguage,
  DayDoc,
  DayTvShowItem,
  TvShowConfig,
  TvTimeOfDay,
  WatchDefaultTimes,
} from '../../shared/types.ts';
import { findNextFreeSlot } from './reconcile';
import { classifyBlock } from './wellbeing';

export function resolveLibraryTvItems(
  dateISO: string,
  shows: readonly TvShowConfig[],
  titleLang: AppLanguage = 'en',
): DayTvShowItem[] {
  const wd = isoWeekdayFromDate(dateISO);
  const out: DayTvShowItem[] = [];
  for (const s of shows) {
    if (s.status === 'waiting') continue;
    if (s.mode !== 'library' || !s.weekdays.includes(wd)) continue;
    const slots = getShowTimeSlotsForWeekday(s, wd);
    for (const tod of slots) {
      out.push({
        showId: s.id,
        tmdbId: s.tmdbId,
        name: resolveShowTitle(s, titleLang),
        posterUrl: posterUrlForPath(s.posterPath),
        runtimeMin: s.runtimeMin,
        mode: 'library',
        preferredTimeOfDay: tod,
        ...(slots.length > 1 ? { slotCountOnDay: slots.length } : {}),
      });
    }
  }
  return out;
}

function timeOfDayRank(tod: TvTimeOfDay | undefined): number {
  if (tod === 'morning') return 0;
  if (tod === 'afternoon') return 1;
  return 2;
}

export function mergeTvDayItems(
  dateISO: string,
  shows: readonly TvShowConfig[],
  remoteAiringItems: readonly DayTvShowItem[],
  titleLang: AppLanguage = 'en',
): DayTvShowItem[] {
  const wd = isoWeekdayFromDate(dateISO);
  const airingById = new Map(remoteAiringItems.map((item) => [item.showId, item]));
  const result: DayTvShowItem[] = [];

  for (const show of shows) {
    if (show.status === 'waiting') continue;
    const slots = getShowTimeSlotsForWeekday(show, wd);
    if (show.mode === 'library') {
      if (show.weekdays.includes(wd)) {
        for (const tod of slots) {
          result.push({
            showId: show.id,
            tmdbId: show.tmdbId,
            name: resolveShowTitle(show, titleLang),
            posterUrl: posterUrlForPath(show.posterPath),
            runtimeMin: show.runtimeMin,
            mode: 'library',
            preferredTimeOfDay: tod,
            ...(slots.length > 1 ? { slotCountOnDay: slots.length } : {}),
          });
        }
      }
    } else {
      const hit = airingById.get(show.id);
      if (hit) {
        for (const tod of slots) {
          result.push({
            ...hit,
            name: resolveShowTitle(show, titleLang),
            preferredTimeOfDay: tod,
            ...(slots.length > 1 ? { slotCountOnDay: slots.length } : {}),
          });
        }
      }
    }
  }
  const locale = titleLang === 'cs' ? 'cs' : 'en';
  result.sort(
    (a, b) =>
      timeOfDayRank(a.preferredTimeOfDay) - timeOfDayRank(b.preferredTimeOfDay)
      || a.name.localeCompare(b.name, locale, { sensitivity: 'base' }),
  );
  return result;
}

export function findWatchSlot(
  doc: DayDoc,
  durationMin: number,
  timeOfDay: TvTimeOfDay = 'evening',
  defaultTimes?: Partial<WatchDefaultTimes>,
): number {
  const dayStart = doc.startHour * 60;
  const dayEnd = (doc.endHour + 1) * 60;
  const dur = Math.min(durationMin, dayEnd - dayStart);

  let awakeStart = dayStart;
  let awakeEnd = dayEnd;
  let breakfastEnd: number | null = null;
  let lunchStart: number | null = null;
  let lunchEnd: number | null = null;
  let dinnerStart: number | null = null;
  let dinnerEnd: number | null = null;

  const sortedBlocks = [...doc.blocks].sort((a, b) => a.startMin - b.startMin);
  for (const b of sortedBlocks) {
    const kind = classifyBlock(b);
    if (kind === 'sleep') {
      if (b.startMin <= dayStart + 60 && b.endMin <= 12 * 60) {
        awakeStart = Math.max(awakeStart, b.endMin);
      }
      if (b.startMin >= 18 * 60) {
        awakeEnd = Math.min(awakeEnd, b.startMin);
      }
    } else if (kind === 'food') {
      if (b.startMin < 11 * 60) {
        breakfastEnd = breakfastEnd == null ? b.endMin : Math.max(breakfastEnd, b.endMin);
      } else if (b.startMin >= 11 * 60 && b.startMin < 15 * 60) {
        if (lunchStart == null) {
          lunchStart = b.startMin;
          lunchEnd = b.endMin;
        }
      } else if (b.startMin >= 16 * 60 && b.startMin < 21 * 60) {
        if (dinnerStart == null) {
          dinnerStart = b.startMin;
          dinnerEnd = b.endMin;
        }
      }
    }
  }

  const effLunchStart = lunchStart ?? 12 * 60;
  const effLunchEnd = lunchEnd ?? 13 * 60;
  const effDinnerStart = dinnerStart ?? 18 * 60;
  const effDinnerEnd = dinnerEnd ?? 19 * 60;

  let pass1Start: number;
  let pass2Start: number;
  let winEnd: number;

  if (timeOfDay === 'morning') {
    pass1Start = Math.max(dayStart, awakeStart, breakfastEnd ?? awakeStart);
    pass2Start = Math.max(dayStart, awakeStart);
    winEnd = Math.min(dayEnd, awakeEnd, effLunchStart);
  } else if (timeOfDay === 'afternoon') {
    pass1Start = Math.max(dayStart, awakeStart, effLunchEnd);
    pass2Start = pass1Start;
    winEnd = Math.min(dayEnd, awakeEnd, effDinnerStart);
  } else {
    pass1Start = Math.max(dayStart, awakeStart, 19 * 60, effDinnerEnd);
    pass2Start = pass1Start;
    winEnd = Math.min(dayEnd, awakeEnd);
  }

  const isCompletelyFree = (s: number) =>
    !doc.blocks.some((b) => b.startMin < s + dur && b.endMin > s);

  const hasNoHardOverlap = (s: number) =>
    !doc.blocks.some((b) => {
      if (!(b.startMin < s + dur && b.endMin > s)) return false;
      if (b.source !== 'skeleton') return true;
      const k = classifyBlock(b);
      return k === 'sleep' || k === 'food';
    });

  // If the user configured a preferred start time for this part of day, try from there first.
  const rawPreferred = defaultTimes?.[timeOfDay];
  if (typeof rawPreferred === 'number' && Number.isFinite(rawPreferred)) {
    const prefStart = Math.max(dayStart, Math.min(dayEnd - dur, Math.round(rawPreferred / 15) * 15));
    const prefLimit = Math.min(dayEnd, awakeEnd);
    for (let s = prefStart; s + dur <= prefLimit; s += 15) {
      if (isCompletelyFree(s)) return s;
    }
    for (let s = prefStart; s + dur <= prefLimit; s += 15) {
      if (hasNoHardOverlap(s)) return s;
    }
  }

  // Pass 1: completely free 15m-aligned slot inside the preferred time-of-day window
  for (let s = Math.ceil(pass1Start / 15) * 15; s + dur <= winEnd; s += 15) {
    if (isCompletelyFree(s)) return s;
  }

  // Pass 2: allow overlapping non-sleep, non-food skeleton routines (e.g. Ranní / Večerní rutina), avoid tasks/events
  for (let s = Math.ceil(pass2Start / 15) * 15; s + dur <= winEnd; s += 15) {
    if (hasNoHardOverlap(s)) return s;
  }

  return findNextFreeSlot(doc, dur);
}

export function findEveningWatchSlot(doc: DayDoc, durationMin: number): number {
  return findWatchSlot(doc, durationMin, 'evening');
}
