import { assignColors } from './colors.ts';
import { clamp, formatMinutesHHMM, isoWeekdayFromDate, posterUrlForPath, resolveShowTitle, snapMinutes } from './date.ts';
import { CATEGORY, TASK_PALETTE } from './defaults.ts';
import type {
  AppLanguage,
  Block,
  BlockSource,
  DayDoc,
  Settings,
  TvBirthdaysDTO,
  TvBlockTimelineStatus,
  TvMediaItemDTO,
  TvNextBlockDTO,
  TvNowBlockDTO,
  TvNowResponse,
  TvTimelineBlockDTO,
} from './types.ts';

export const UPCOMING_BLOCKS_LIMIT = 4;
const TODAY_MEDIA_LIMIT = 6;

const SECONDS_PER_DAY = 86_400;

const SLEEP_RE = /\b(spanek|spat|usnout|sleep|bedtime)\b/;
const FOOD_OR_BREAK_RE =
  /\b(svacin\w*|svaca|snidan\w*|obed|obedv\w*|vecer[ei]|jidl\w*|najist|jist|ovoce|jogurt\w*|protein\w*|smoothie|polevk\w*|snack\w*|breakfast|lunch|dinner|supper|meal\w*|eat|eating|food|pauz\w*|prestavk\w*|odpocin\w*|oddech\w*|relax\w*|prochazk\w*|protahn\w*|stretching|slofik|meditac\w*|dechov\w*|break|rest|walk|nap|recharge|breather|stretch)\b/;

function stripDiacriticsLower(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function isSleepBlock(block: Pick<Block, 'label' | 'color' | 'source'>): boolean {
  const norm = stripDiacriticsLower(block.label);
  if (SLEEP_RE.test(norm)) return true;
  if (block.source === 'skeleton' && block.color.toLowerCase() === CATEGORY.sleep.toLowerCase()) return true;
  return false;
}

export function isBreakOrMealBlock(block: Pick<Block, 'label' | 'color'>): boolean {
  const norm = stripDiacriticsLower(block.label);
  if (FOOD_OR_BREAK_RE.test(norm)) return true;
  if (block.color.toLowerCase() === CATEGORY.meal.toLowerCase()) return true;
  return false;
}

function isValidBlock(block: Block): boolean {
  return (
    Number.isFinite(block.startMin)
    && Number.isFinite(block.endMin)
    && block.endMin > block.startMin
  );
}

/**
 * Tier 0 = explicit non-skeleton blocks (calendar, todoist, manual work/media/breaks).
 * Tier 1 = background skeleton routines.
 */
function blockPriorityTier(block: Block): number {
  return block.source === 'skeleton' ? 1 : 0;
}

function blockSourceRank(source: BlockSource): number {
  switch (source) {
    case 'calendar':
      return 0;
    case 'todoist':
      return 1;
    case 'manual':
      return 2;
    case 'skeleton':
      return 3;
  }
}

/**
 * When multiple blocks overlap at `nowSecOfDay`, prefer:
 * 1. Active non-skeleton work/media/events over background skeleton routines.
 * 2. Earliest ending block (most immediate countdown target).
 * 3. Later starting (more narrowly scoped) block on equal end time.
 * 4. Deterministic source rank & id tie-breaker.
 */
function compareActiveBlocks(a: Block, b: Block): number {
  const tierDiff = blockPriorityTier(a) - blockPriorityTier(b);
  if (tierDiff !== 0) return tierDiff;
  if (a.endMin !== b.endMin) return a.endMin - b.endMin;
  if (a.startMin !== b.startMin) return b.startMin - a.startMin;
  const srcDiff = blockSourceRank(a.source) - blockSourceRank(b.source);
  if (srcDiff !== 0) return srcDiff;
  return a.id.localeCompare(b.id);
}

/**
 * Sort upcoming blocks by start time first, then apply the same overlap priority
 * so `nextBlock` matches the block that will become `currentBlock` when it starts.
 */
function compareUpcomingBlocks(a: Block, b: Block): number {
  if (a.startMin !== b.startMin) return a.startMin - b.startMin;
  const tierDiff = blockPriorityTier(a) - blockPriorityTier(b);
  if (tierDiff !== 0) return tierDiff;
  if (a.endMin !== b.endMin) return a.endMin - b.endMin;
  const srcDiff = blockSourceRank(a.source) - blockSourceRank(b.source);
  if (srcDiff !== 0) return srcDiff;
  return a.id.localeCompare(b.id);
}

function extractJellyfinItemId(block: Pick<Block, 'sourceId' | 'coverUrl'>): string | undefined {
  const sid = block.sourceId ?? '';
  const sidMatch = sid.match(/^(?:tv|movie):onair:([A-Za-z0-9-]+)(?::|$)/);
  if (sidMatch) return sidMatch[1];
  const cover = block.coverUrl ?? '';
  const coverMatch = cover.match(/[?&]itemId=([A-Za-z0-9-]+)/);
  if (coverMatch) return coverMatch[1];
  return undefined;
}

function buildJellyfinPlayUrl(jellyfinBaseUrl: string | undefined, itemId: string | undefined): string | undefined {
  if (!jellyfinBaseUrl || !itemId) return undefined;
  const clean = jellyfinBaseUrl.trim().replace(/\/+$/, '');
  if (!clean) return undefined;
  return `${clean}/web/index.html#!/details?id=${encodeURIComponent(itemId)}`;
}

export interface TvPlaybackMeta {
  playableItemId?: string;
  playbackPositionMs?: number;
  isExternal?: boolean;
  externalUrl?: string;
}

export interface TvNowExtras {
  extraMedia?: TvMediaItemDTO[];
  hasResolvedMedia?: boolean;
  birthdays?: TvBirthdaysDTO;
  jellyfinBaseUrl?: string;
  jellyfinServerId?: string;
  jellyfinUserId?: string;
  playbackMetaByKey?: Record<string, TvPlaybackMeta>;
  colorMap?: Record<string, string>;
}

function toBaseBlockDto(block: Block, extras?: TvNowExtras) {
  const durationMin = Number((block.endMin - block.startMin).toFixed(2));
  const breakOrMeal = isBreakOrMealBlock(block);
  const rawId = extractJellyfinItemId(block);
  const meta = rawId ? extras?.playbackMetaByKey?.[rawId] : undefined;
  const isExternal = Boolean(meta?.isExternal);
  const externalUrl = meta?.externalUrl;
  const jellyfinItemId = isExternal ? undefined : (meta?.playableItemId || rawId);
  const playUrl = isExternal
    ? externalUrl
    : buildJellyfinPlayUrl(extras?.jellyfinBaseUrl, jellyfinItemId);
  return {
    id: block.id,
    label: block.label,
    startMin: block.startMin,
    endMin: block.endMin,
    startTime: formatMinutesHHMM(block.startMin),
    endTime: formatMinutesHHMM(block.endMin),
    durationMin,
    color: extras?.colorMap?.[block.id] ?? block.color,
    source: block.source,
    ...(block.sourceId ? { sourceId: block.sourceId } : {}),
    ...(block.projectName ? { projectName: block.projectName } : {}),
    ...(block.calendarName ? { calendarName: block.calendarName } : {}),
    ...(block.coverUrl ? { coverUrl: block.coverUrl } : {}),
    ...(block.priority !== undefined ? { priority: block.priority } : {}),
    ...(block.completed ? { completed: true } : {}),
    ...(block.tentative ? { tentative: true } : {}),
    ...(breakOrMeal ? { isBreakOrMeal: true } : {}),
    ...(jellyfinItemId ? { jellyfinItemId } : {}),
    ...(jellyfinItemId && extras?.jellyfinServerId ? { jellyfinServerId: extras.jellyfinServerId } : {}),
    ...(jellyfinItemId && extras?.jellyfinUserId ? { jellyfinUserId: extras.jellyfinUserId } : {}),
    ...(meta?.playbackPositionMs && meta.playbackPositionMs > 0 ? { playbackPositionMs: meta.playbackPositionMs } : {}),
    ...(isExternal ? { isExternal: true } : {}),
    ...(externalUrl ? { externalUrl } : {}),
    ...(playUrl ? { playUrl } : {}),
  };
}

function collectTodayMedia(
  doc: DayDoc,
  settings: Partial<Pick<Settings, 'books' | 'tvShows' | 'tvTitleLanguage'>> | null | undefined,
  extraMedia: TvMediaItemDTO[] = [],
  hasResolvedMedia = false,
): TvMediaItemDTO[] {
  const items: TvMediaItemDTO[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: TvMediaItemDTO) => {
    if (!item.coverUrl || items.length >= TODAY_MEDIA_LIMIT) return;
    const key = `${item.kind}:${item.coverUrl}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };

  // 1. Active book(s) from settings
  for (const book of settings?.books ?? []) {
    if (book.coverUrl) {
      pushUnique({
        id: `book:${book.id}`,
        kind: 'book',
        title: book.title,
        coverUrl: book.coverUrl,
      });
    }
  }

  // 2. Extra resolved media (e.g., from On Air for Jellyfin / TMDB day cache)
  for (const m of extraMedia) {
    pushUnique(m);
  }

  // 3. Scheduled media blocks on today's sheet with covers
  for (const block of doc.blocks) {
    if (!block.coverUrl) continue;
    const sid = block.sourceId ?? '';
    const kind: TvMediaItemDTO['kind'] = sid.startsWith('book:')
      ? 'book'
      : sid.startsWith('movie:')
        ? 'movie'
        : 'tv';
    pushUnique({
      id: sid || `block:${block.id}`,
      kind,
      title: block.label,
      coverUrl: block.coverUrl,
    });
  }

  // 4. Day's planned movies
  for (const movie of doc.movies ?? []) {
    const cover = movie.posterUrl || posterUrlForPath(movie.posterPath);
    if (cover) {
      pushUnique({
        id: `movie:${movie.id}`,
        kind: 'movie',
        title: movie.title,
        coverUrl: cover,
      });
    }
  }

  // 5. Fallback: library TV shows assigned to today's weekday in settings
  // Only when On Air / TMDB day resolution hasn't already provided today's shows,
  // and never include `mode === 'airing'` shows here (airing shows may be on hiatus).
  if (!hasResolvedMedia && extraMedia.length === 0 && /^\d{4}-\d{2}-\d{2}$/.test(doc.date)) {
    const wd = isoWeekdayFromDate(doc.date);
    const titleLang = settings?.tvTitleLanguage === 'cs' ? 'cs' : 'en';
    for (const show of settings?.tvShows ?? []) {
      if (show.status === 'waiting') continue;
      if (show.mode !== 'library') continue;
      if (!show.weekdays?.includes(wd)) continue;
      const cover = posterUrlForPath(show.posterPath);
      if (cover) {
        pushUnique({
          id: `tv:${show.id}`,
          kind: 'tv',
          title: resolveShowTitle(show, titleLang),
          coverUrl: cover,
        });
      }
    }
  }

  return items;
}

/**
 * Resolves `nowSecOfDay` from optional query parameters (`nowMin`, `nowSec`).
 * Accepts either:
 * - `nowSec` as full seconds since midnight (0..86400), OR
 * - `nowMin` as minutes since midnight (0..1440) optionally paired with `nowSec` as sub-minute seconds (0..59).
 */
export function parseTvNowSecOfDay(params: {
  nowMin?: string | null;
  nowSec?: string | null;
  defaultSecOfDay: number;
}): number {
  const rawMin = params.nowMin != null && params.nowMin.trim() !== '' ? Number(params.nowMin) : NaN;
  const rawSec = params.nowSec != null && params.nowSec.trim() !== '' ? Number(params.nowSec) : NaN;
  const hasMin = Number.isFinite(rawMin);
  const hasSec = Number.isFinite(rawSec);

  let resolved = params.defaultSecOfDay;
  if (hasSec && hasMin) {
    if (rawSec >= 0 && rawSec < 60 && rawMin > 0) {
      resolved = Math.floor(rawMin) * 60 + Math.floor(rawSec);
    } else {
      resolved = Math.floor(rawSec);
    }
  } else if (hasSec) {
    resolved = Math.floor(rawSec);
  } else if (hasMin) {
    resolved = Math.floor(rawMin) * 60;
  }

  return clamp(Math.floor(Number.isFinite(resolved) ? resolved : 0), 0, SECONDS_PER_DAY);
}

/**
 * Pure, framework-free state builder for the Android TV Pomodoro display.
 */
export function buildTvNowState(
  doc: DayDoc,
  settings: Partial<Pick<Settings, 'language' | 'books' | 'tvShows' | 'tvTitleLanguage' | 'taskPalette'>> | null | undefined,
  nowSecOfDay: number,
  serverTimeIso: string,
  extras?: TvNowExtras,
): TvNowResponse {
  const colorMap = extras?.colorMap ?? assignColors(doc.blocks, settings?.taskPalette ?? TASK_PALETTE);
  extras = { ...extras, colorMap };
  const nowSec = clamp(
    Math.floor(Number.isFinite(nowSecOfDay) ? nowSecOfDay : 0),
    0,
    SECONDS_PER_DAY,
  );
  const nowMin = Math.floor(nowSec / 60);
  const language: AppLanguage = settings?.language === 'en' ? 'en' : 'cs';

  const validBlocks = doc.blocks.filter(isValidBlock);

  // Detect overnight sleep continuity across midnight (e.g. 23:00–24:00 + 00:00–06:00 + 06:00–07:00)
  const sleepBlocks = validBlocks.filter(isSleepBlock);
  const morningCutoffMin = Math.max(doc.startHour * 60, 420);
  const morningSleep = sleepBlocks
    .filter((b) => b.startMin <= morningCutoffMin && b.endMin <= 600)
    .sort((a, b) => a.startMin - b.startMin)[0] ?? null;
  const nightSleep = sleepBlocks
    .filter((b) => b.endMin >= 1440 || (doc.endHour >= 23 && b.endMin >= doc.endHour * 60))
    .sort((a, b) => b.endMin - a.endMin)[0] ?? null;

  const hasOvernightSleep = Boolean(
    (morningSleep && nightSleep)
    || (morningSleep && morningSleep.startMin <= doc.startHour * 60 + 15)
    || (nightSleep && nightSleep.endMin >= 1440),
  );
  const overnightEndMin = morningSleep ? morningSleep.endMin : doc.startHour * 60;
  const overnightEndSec = Math.round(overnightEndMin * 60);

  const activeCandidates = validBlocks
    .filter((b) => {
      const startSec = Math.round(b.startMin * 60);
      const endSec = Math.round(b.endMin * 60);
      return startSec <= nowSec && nowSec < endSec;
    })
    .sort(compareActiveBlocks);

  let currentBlock: TvNowBlockDTO | null = null;
  let concurrentBlocks: TvNowBlockDTO[] = [];
  let inOvernightSleep = false;

  if (activeCandidates.length > 0) {
    const active = activeCandidates[0];
    const startSec = Math.round(active.startMin * 60);
    const endSec = Math.round(active.endMin * 60);

    // If active block is the morning or night half of an overnight sleep window, present the full overnight span
    if (hasOvernightSleep && morningSleep && active.id === morningSleep.id) {
      inOvernightSleep = true;
      const preMidnightSec = nightSleep ? Math.max(0, (1440 - nightSleep.startMin) * 60) : 0;
      const totalSec = Math.max(1, preMidnightSec + overnightEndSec);
      const elapsedSec = clamp(preMidnightSec + nowSec, 0, totalSec);
      const remainingSec = clamp(overnightEndSec - nowSec, 0, totalSec);
      currentBlock = {
        ...toBaseBlockDto(active, extras),
        startMin: nightSleep ? nightSleep.startMin : 0,
        endMin: overnightEndMin,
        startTime: nightSleep ? formatMinutesHHMM(nightSleep.startMin) : '00:00',
        endTime: formatMinutesHHMM(overnightEndMin),
        durationMin: Number((totalSec / 60).toFixed(2)),
        elapsedSec,
        remainingSec,
        totalSec,
        progress: clamp(elapsedSec / totalSec, 0, 1),
      };
    } else if (hasOvernightSleep && nightSleep && active.id === nightSleep.id && overnightEndSec > 0) {
      const preMidnightTotalSec = Math.max(0, SECONDS_PER_DAY - startSec);
      const totalSec = Math.max(1, preMidnightTotalSec + overnightEndSec);
      const elapsedSec = clamp(nowSec - startSec, 0, totalSec);
      const remainingSec = clamp((SECONDS_PER_DAY - nowSec) + overnightEndSec, 0, totalSec);
      currentBlock = {
        ...toBaseBlockDto(active, extras),
        endMin: overnightEndMin,
        endTime: formatMinutesHHMM(overnightEndMin),
        durationMin: Number((totalSec / 60).toFixed(2)),
        elapsedSec,
        remainingSec,
        totalSec,
        progress: clamp(elapsedSec / totalSec, 0, 1),
      };
    } else {
      const totalSec = Math.max(1, endSec - startSec);
      const elapsedSec = clamp(nowSec - startSec, 0, totalSec);
      const remainingSec = clamp(endSec - nowSec, 0, totalSec);
      const progress = clamp(elapsedSec / totalSec, 0, 1);

      currentBlock = {
        ...toBaseBlockDto(active, extras),
        elapsedSec,
        remainingSec,
        totalSec,
        progress,
      };
    }

    // Any OTHER simultaneously active blocks right now (e.g. Snídaně + Fleabag at the same time)
    concurrentBlocks = activeCandidates.slice(1).map((other) => {
      const s = Math.round(other.startMin * 60);
      const e = Math.round(other.endMin * 60);
      const tot = Math.max(1, e - s);
      const el = clamp(nowSec - s, 0, tot);
      const rem = clamp(e - nowSec, 0, tot);
      return {
        ...toBaseBlockDto(other, extras),
        elapsedSec: el,
        remainingSec: rem,
        totalSec: tot,
        progress: clamp(el / tot, 0, 1),
      };
    });
  } else if (hasOvernightSleep && nowSec < overnightEndSec) {
    // Between 00:00 and the start of the morning sleep block (e.g. 00:00–06:00)
    inOvernightSleep = true;
    const sleepTemplate = morningSleep ?? nightSleep!;
    const preMidnightSec = nightSleep ? Math.max(0, (1440 - nightSleep.startMin) * 60) : 0;
    const totalSec = Math.max(1, preMidnightSec + overnightEndSec);
    const elapsedSec = clamp(preMidnightSec + nowSec, 0, totalSec);
    const remainingSec = clamp(overnightEndSec - nowSec, 0, totalSec);
    currentBlock = {
      ...toBaseBlockDto(sleepTemplate, extras),
      id: sleepTemplate.id,
      startMin: nightSleep ? nightSleep.startMin : 0,
      endMin: overnightEndMin,
      startTime: nightSleep ? formatMinutesHHMM(nightSleep.startMin) : '00:00',
      endTime: formatMinutesHHMM(overnightEndMin),
      durationMin: Number((totalSec / 60).toFixed(2)),
      elapsedSec,
      remainingSec,
      totalSec,
      progress: clamp(elapsedSec / totalSec, 0, 1),
    };
  }

  const allUpcomingSorted = validBlocks
    .filter((b) => {
      if (inOvernightSleep && morningSleep && b.id === morningSleep.id) return false;
      return Math.round(b.startMin * 60) > nowSec;
    })
    .sort(compareUpcomingBlocks)
    .map((block) => {
      const startSec = Math.round(block.startMin * 60);
      return {
        ...toBaseBlockDto(block, extras),
        startsInSec: Math.max(0, startSec - nowSec),
      };
    });

  const nextBlock = allUpcomingSorted[0] ?? null;
  const nextConcurrent = nextBlock
    ? allUpcomingSorted.slice(1).filter((b) => b.startMin === nextBlock.startMin)
    : [];
  const nextConcurrentIds = new Set(nextConcurrent.map((b) => b.id));
  const upcomingBlocks: TvNextBlockDTO[] = allUpcomingSorted
    .filter((b) => !nextConcurrentIds.has(b.id))
    .slice(0, UPCOMING_BLOCKS_LIMIT);

  const allBlocks: TvTimelineBlockDTO[] = [...validBlocks]
    .sort(compareUpcomingBlocks)
    .map((block) => {
      const startSec = Math.round(block.startMin * 60);
      const endSec = Math.round(block.endMin * 60);
      const status: TvBlockTimelineStatus =
        currentBlock && block.id === currentBlock.id
          ? 'current'
          : endSec <= nowSec
            ? 'past'
            : startSec <= nowSec && nowSec < endSec
              ? 'current'
              : 'upcoming';
      return {
        ...toBaseBlockDto(block, extras),
        status,
      };
    });

  const todayMedia = collectTodayMedia(doc, settings, extras?.extraMedia, extras?.hasResolvedMedia);
  const birthdays: TvBirthdaysDTO = {
    today: extras?.birthdays?.today ?? [],
    tomorrow: extras?.birthdays?.tomorrow ?? [],
  };

  return {
    date: doc.date,
    title: doc.title,
    quote: doc.quote,
    language,
    serverTimeIso,
    nowSecOfDay: nowSec,
    nowMin,
    currentBlock,
    concurrentBlocks,
    nextBlock,
    nextConcurrent,
    upcomingBlocks,
    allBlocks,
    todayMedia,
    birthdays,
    elapsedSec: currentBlock?.elapsedSec ?? 0,
    remainingSec: currentBlock?.remainingSec ?? 0,
    totalSec: currentBlock?.totalSec ?? 0,
    progress: currentBlock?.progress ?? 0,
    startsInSec: nextBlock?.startsInSec ?? null,
  };
}

export type TvBlockActionKind = 'start_early' | 'delay' | 'complete_todoist' | 'complete_and_next';

export interface TvActionResult {
  doc: DayDoc;
  updatedBlock: Block | null;
  todoistAction: 'schedule' | 'close' | null;
}

/**
 * Pure mutator for Android TV quick actions:
 * - `start_early`: pulls a scheduled block to start right now (snapped to 7.5-min grid),
 *   trimming any overlapping active non-skeleton block if needed.
 * - `delay`: shifts a block forward by `delayMin` (default 15m), clamped to day bounds.
 * - `complete_todoist`: marks a Todoist block `completed: true` while keeping it on the sheet.
 */
export function applyTvActionToDay(
  doc: DayDoc,
  params: {
    action: TvBlockActionKind;
    blockId: string;
    nowMin: number;
    delayMin?: number;
  },
): TvActionResult {
  const target = doc.blocks.find((b) => b.id === params.blockId);
  if (!target) {
    return { doc, updatedBlock: null, todoistAction: null };
  }

  const dayStart = doc.startHour * 60;
  const dayEnd = (doc.endHour + 1) * 60;

  if (params.action === 'complete_todoist') {
    const updated: Block = { ...target, completed: true };
    const nextDoc: DayDoc = {
      ...doc,
      blocks: doc.blocks.map((b) => (b.id === target.id ? updated : b)),
    };
    const todoistAction = target.source === 'todoist' && target.sourceId && !target.completed
      ? 'close'
      : null;
    return { doc: nextDoc, updatedBlock: updated, todoistAction };
  }

  if (params.action === 'complete_and_next') {
    const rawNow = Number.isFinite(params.nowMin) ? params.nowMin : target.endMin;
    const snappedNow = clamp(snapMinutes(rawNow), dayStart, dayEnd);
    const trimmedEnd =
      snappedNow > target.startMin && snappedNow < target.endMin
        ? Math.max(target.startMin + 7.5, snappedNow)
        : target.endMin;
    const updatedTarget: Block = { ...target, completed: true, endMin: trimmedEnd };

    const nextCandidate = [...doc.blocks]
      .filter((b) => b.id !== target.id && !b.completed && b.startMin >= target.startMin && b.endMin > snappedNow)
      .sort((a, b) => a.startMin - b.startMin)[0];

    let nextBlocks = doc.blocks.map((b) => (b.id === target.id ? updatedTarget : b));
    if (nextCandidate && nextCandidate.startMin > trimmedEnd) {
      const nextDur = Math.max(7.5, nextCandidate.endMin - nextCandidate.startMin);
      const pullStart = clamp(trimmedEnd, dayStart, Math.max(dayStart, dayEnd - nextDur));
      const pullEnd = Math.min(dayEnd, pullStart + nextDur);
      nextBlocks = nextBlocks.map((b) =>
        b.id === nextCandidate.id ? { ...b, startMin: pullStart, endMin: pullEnd } : b,
      );
    }

    const nextDoc: DayDoc = { ...doc, blocks: nextBlocks };
    const todoistAction = target.source === 'todoist' && target.sourceId && !target.completed
      ? 'close'
      : null;
    return { doc: nextDoc, updatedBlock: updatedTarget, todoistAction };
  }

  const dur = Math.max(7.5, target.endMin - target.startMin);

  if (params.action === 'delay') {
    const shift = Number.isFinite(params.delayMin) && (params.delayMin ?? 0) > 0
      ? Number(params.delayMin)
      : 15;
    const newStart = clamp(snapMinutes(target.startMin + shift), dayStart, Math.max(dayStart, dayEnd - dur));
    const newEnd = Math.min(dayEnd, newStart + dur);
    const updated: Block = { ...target, startMin: newStart, endMin: newEnd };
    const nextDoc: DayDoc = {
      ...doc,
      blocks: doc.blocks.map((b) => (b.id === target.id ? updated : b)),
    };
    const todoistAction = target.source === 'todoist' && target.sourceId && !target.completed
      ? 'schedule'
      : null;
    return { doc: nextDoc, updatedBlock: updated, todoistAction };
  }

  // `start_early`: pull target block to start at snapped nowMin
  const rawNow = Number.isFinite(params.nowMin) ? params.nowMin : target.startMin;
  const newStart = clamp(snapMinutes(rawNow), dayStart, Math.max(dayStart, dayEnd - dur));
  const newEnd = Math.min(dayEnd, newStart + dur);
  const updated: Block = { ...target, startMin: newStart, endMin: newEnd };

  const nextBlocks = doc.blocks.map((b) => {
    if (b.id === target.id) return updated;
    // If an active non-skeleton block was currently running across newStart, trim its end cleanly
    if (b.source !== 'skeleton' && b.startMin < newStart && b.endMin > newStart) {
      return { ...b, endMin: newStart };
    }
    return b;
  });

  const nextDoc: DayDoc = { ...doc, blocks: nextBlocks };
  const todoistAction = target.source === 'todoist' && target.sourceId && !target.completed
    ? 'schedule'
    : null;
  return { doc: nextDoc, updatedBlock: updated, todoistAction };
}
