import { clamp, formatMinutesHHMM } from './date.ts';
import type {
  AppLanguage,
  Block,
  BlockSource,
  DayDoc,
  Settings,
  TvNextBlockDTO,
  TvNowBlockDTO,
  TvNowResponse,
} from './types.ts';

export const UPCOMING_BLOCKS_LIMIT = 4;

const SECONDS_PER_DAY = 86_400;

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

function toBaseBlockDto(block: Block) {
  const durationMin = Number((block.endMin - block.startMin).toFixed(2));
  return {
    id: block.id,
    label: block.label,
    startMin: block.startMin,
    endMin: block.endMin,
    startTime: formatMinutesHHMM(block.startMin),
    endTime: formatMinutesHHMM(block.endMin),
    durationMin,
    color: block.color,
    source: block.source,
    ...(block.sourceId ? { sourceId: block.sourceId } : {}),
    ...(block.projectName ? { projectName: block.projectName } : {}),
    ...(block.calendarName ? { calendarName: block.calendarName } : {}),
    ...(block.coverUrl ? { coverUrl: block.coverUrl } : {}),
    ...(block.priority !== undefined ? { priority: block.priority } : {}),
  };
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
  settings: Pick<Settings, 'language'> | null | undefined,
  nowSecOfDay: number,
  serverTimeIso: string,
): TvNowResponse {
  const nowSec = clamp(
    Math.floor(Number.isFinite(nowSecOfDay) ? nowSecOfDay : 0),
    0,
    SECONDS_PER_DAY,
  );
  const nowMin = Math.floor(nowSec / 60);
  const language: AppLanguage = settings?.language === 'en' ? 'en' : 'cs';

  const validBlocks = doc.blocks.filter(isValidBlock);

  const activeCandidates = validBlocks
    .filter((b) => {
      const startSec = Math.round(b.startMin * 60);
      const endSec = Math.round(b.endMin * 60);
      return startSec <= nowSec && nowSec < endSec;
    })
    .sort(compareActiveBlocks);

  let currentBlock: TvNowBlockDTO | null = null;
  if (activeCandidates.length > 0) {
    const active = activeCandidates[0];
    const startSec = Math.round(active.startMin * 60);
    const endSec = Math.round(active.endMin * 60);
    const totalSec = Math.max(1, endSec - startSec);
    const elapsedSec = clamp(nowSec - startSec, 0, totalSec);
    const remainingSec = clamp(endSec - nowSec, 0, totalSec);
    const progress = clamp(elapsedSec / totalSec, 0, 1);

    currentBlock = {
      ...toBaseBlockDto(active),
      elapsedSec,
      remainingSec,
      totalSec,
      progress,
    };
  }

  const upcomingBlocks: TvNextBlockDTO[] = validBlocks
    .filter((b) => Math.round(b.startMin * 60) > nowSec)
    .sort(compareUpcomingBlocks)
    .slice(0, UPCOMING_BLOCKS_LIMIT)
    .map((block) => {
      const startSec = Math.round(block.startMin * 60);
      return {
        ...toBaseBlockDto(block),
        startsInSec: Math.max(0, startSec - nowSec),
      };
    });

  const nextBlock = upcomingBlocks[0] ?? null;

  return {
    date: doc.date,
    title: doc.title,
    quote: doc.quote,
    language,
    serverTimeIso,
    nowSecOfDay: nowSec,
    nowMin,
    currentBlock,
    nextBlock,
    upcomingBlocks,
    elapsedSec: currentBlock?.elapsedSec ?? 0,
    remainingSec: currentBlock?.remainingSec ?? 0,
    totalSec: currentBlock?.totalSec ?? 0,
    progress: currentBlock?.progress ?? 0,
    startsInSec: nextBlock?.startsInSec ?? null,
  };
}
