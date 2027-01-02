import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { addDaysISO, todayISOInZone } from '../../shared/date.ts';
import type {
  AllDayEvent,
  BirthdaySummary,
  Block,
  BookConfig,
  DayDoc,
  DayMovieItem,
  DayTvShowItem,
  GoogleCalendarDTO,
  NormalizedTodoistTask,
  ReplanCutBlock,
  SecretsStatus,
  Settings,
  TodoistProjectDTO,
  UpdateCheckResponse,
} from '../../shared/types.ts';
import { api, getBrowserTimeZone } from '../api/client';
import { CATEGORY, DEFAULT_SETTINGS } from '../constants';
import { extractPaletteFromImageUrl, isNearWhiteColor } from '../core/bookColor';
import { assignColors } from '../core/colors';
import { appendPrintRecord } from '../core/printVersion';
import {
  replanWakeUp,
  type WakeUpReplanOptions,
  type WakeUpReplanResult,
} from '../core/replanWakeUp';
import { findWatchSlot } from '../core/tvShows';
import { analyzeWellbeing, classifyBlock, type WellbeingFixKind } from '../core/wellbeing';
import { MESSAGES } from '../i18n';
import { recordProjectUsage } from '../persistence/projectUsage';
import {
  addBlock,
  createBlock,
  deleteBlock,
  moveBlock,
  resizeBlock,
  updateBlock,
} from '../core/model';
import {
  findNextFreeSlot,
  reconcileCalendarBlocks,
  reconcileTodoistDay,
} from '../core/reconcile';
import { clamp, MIN_BLOCK, snapMinutes } from '../core/time';

export type TaskSyncState = 'syncing' | 'synced' | 'error';

export interface ScheduleWritePayload {
  action: 'schedule' | 'unschedule' | 'defer' | 'clear_due';
  date?: string;
  startMin?: number;
  durationMin?: number;
  isRecurring?: boolean;
}

export interface CreatorAnchor {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface CreatorState {
  sessionKey: number;
  startMin: number;
  durationMin: number;
  anchorRect: CreatorAnchor | null;
}

export interface CommitCreatorInput {
  label: string;
  startMin: number;
  durationMin: number;
  addToTodoist?: boolean;
  projectId?: string;
  priority?: 1 | 2 | 3 | 4;
  keepOpenForNext?: boolean;
}

interface PlannerState {
  doc: DayDoc | null;
  settings: Settings;
  secretsStatus: SecretsStatus;
  selectedId: string | null;
  colorMap: Record<string, string>;
  birthdays: string[];
  upcomingBirthdays: BirthdaySummary;
  allDayEvents: AllDayEvent[];
  calendars: GoogleCalendarDTO[];
  todoistTasks: NormalizedTodoistTask[];
  todoistProjects: TodoistProjectDTO[];
  calendarSyncing: boolean;
  todoistSyncing: boolean;
  todoistHasSynced: boolean;
  tvSyncing: boolean;
  tvAiringByDate: Record<string, DayTvShowItem[]>;
  onAirSyncing: boolean;
  onAirByDate: Record<string, { shows: DayTvShowItem[]; movies: DayMovieItem[] }>;
  updateInfo: UpdateCheckResponse | null;
  checkingUpdate: boolean;
  updateDismissed: boolean;
  undoToast: { label: string; date: string; block: Block; removedMovie?: DayMovieItem } | null;
  bannerError: string | null;
  warnings: string[];
  taskSyncStatus: Record<string, TaskSyncState>;
  taskSyncError: Record<string, string>;
  dragPreview: { startMin: number; durMin: number } | null;
  creator: CreatorState | null;
  creatorPreview: { startMin: number; durMin: number } | null;
  hoveredWellbeingIssueId: string | null;

  bootstrap: (initialDate?: string) => Promise<void>;
  openDate: (date: string) => Promise<void>;
  refreshCurrentDayFromServer: (opts?: { force?: boolean }) => Promise<void>;
  select: (id: string | null) => void;
  setDragPreview: (p: { startMin: number; durMin: number } | null) => void;
  setCreatorPreview: (p: { startMin: number; durMin: number } | null) => void;
  setHoveredWellbeingIssueId: (id: string | null) => void;
  dismissBannerError: () => void;
  dismissWarnings: () => void;

  syncCalendar: (date?: string) => Promise<void>;
  syncTodoist: () => Promise<void>;
  syncTvDay: (date?: string) => Promise<void>;
  syncOnAir: (date?: string) => Promise<void>;
  connectOnAir: (input: {
    serverUrl?: string;
    remoteUrl?: string;
    username?: string;
    password?: string;
    accessToken?: string;
  }) => Promise<boolean>;
  updateOnAirUrls: (input: { serverUrl?: string; remoteUrl?: string }) => Promise<boolean>;
  disconnectOnAir: () => Promise<void>;
  checkForUpdate: (force?: boolean) => Promise<void>;
  dismissUpdateBanner: () => void;
  undoLastDelete: () => void;
  dismissUndoToast: () => void;
  loadCalendarsList: () => Promise<void>;

  addManualBlock: (at: { startMin: number; durMin?: number }, label?: string) => void;
  scheduleTvShowOnGrid: (item: DayTvShowItem, rawStartMin?: number) => void;
  scheduleMovieOnGrid: (movie: {
    id?: string;
    tmdbId: number;
    title: string;
    posterPath: string | null;
    posterUrl?: string | null;
    runtimeMin: number;
    releaseYear?: string | null;
    onAirItemId?: string;
  }, rawStartMin?: number) => void;
  removeDayMovie: (movie: number | { tmdbId: number; onAirItemId?: string }) => void;
  placeBookOnGrid: (book: BookConfig, startMin: number) => void;
  insertWellbeingFix: (fix: {
    fixKind: WellbeingFixKind;
    startMin: number;
    durationMin?: number;
    label?: string;
  }) => void;
  fixAllWellbeingIssues: () => void;
  dismissWellbeingIssue: (issueId: string) => void;
  restoreDismissedWellbeingIssues: () => void;
  openCreator: (arg?: number | { startMin?: number; durationMin?: number; anchorRect?: CreatorAnchor | null }) => void;
  commitCreator: (input: CommitCreatorInput) => Promise<void>;
  cancelCreator: () => void;

  move: (id: string, to: { startMin: number }) => void;
  resize: (id: string, edges: { startMin?: number; endMin?: number }) => void;
  edit: (id: string, patch: Partial<Block>) => void;
  remove: (id: string) => void;
  replanFromWakeUp: (
    wakeMin: number,
    options?: Pick<WakeUpReplanOptions, 'overrides' | 'skipDaytimeMedia'>,
  ) => WakeUpReplanResult | null;
  lastWakeUpSnapshot: DayDoc | null;
  undoWakeUpReplan: () => void;
  restoreReplanCutBlock: (blockId: string, startMin?: number) => void;
  dismissReplanCutBlock: (blockId?: string) => void;
  recordPrint: (at?: Date) => void;
  promoteBlockToTodoist: (blockId: string, opts?: { projectId?: string; priority?: 1 | 2 | 3 | 4 }) => Promise<void>;

  scheduleTaskOnGrid: (taskId: string, startMin?: number) => void;
  unscheduleTodoistBlock: (blockId: string) => void;
  deferTodoistTask: (taskId: string, targetDate?: string | null) => void;
  hideTodoistTaskForDay: (taskId: string) => void;
  unhideTodoistTaskForDay: (taskId: string) => void;
  hideCalendarEventForDay: (eventBlockId: string) => void;
  completeTodoistTask: (taskId: string) => Promise<void>;
  deleteTodoistTaskPermanently: (taskId: string) => Promise<void>;
  retryTaskSync: (taskId: string) => Promise<void>;

  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  saveSecrets: (patch: {
    todoistToken?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    tmdbApiKey?: string;
  }) => Promise<void>;
  disconnectGoogle: () => Promise<void>;
  saveSkeletonAndRollForward: () => Promise<void>;
  setRange: (startHour: number, endHour: number) => void;
  setText: (patch: { title?: string; quote?: string }) => void;
  applyBootstrapData: (data: { settings: Settings; secretsStatus: SecretsStatus; day?: DayDoc }) => void;
}

const DEFAULT_SECRETS_STATUS: SecretsStatus = {
  hasTodoistToken: false,
  todoistUserIdDetected: null,
  hasGoogleCredentials: false,
  googleClientId: '',
  googleConnected: false,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
};

let navSeq = 0;
const daySaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingDayDocs = new Map<string, DayDoc>();
const todoistWriteTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingTodoistPayloads = new Map<string, ScheduleWritePayload>();
const failedTodoistPayloads = new Map<string, ScheduleWritePayload>();
let lastWakeUpUndoMeta: {
  tomorrowDate: string;
  movedManualBlockIds: string[];
  previousTodoistTasks: NormalizedTodoistTask[];
} | null = null;

export function resetStoreTimersForTest(): void {
  navSeq = 0;
  lastWakeUpUndoMeta = null;
  for (const t of daySaveTimers.values()) clearTimeout(t);
  daySaveTimers.clear();
  pendingDayDocs.clear();
  for (const t of todoistWriteTimers.values()) clearTimeout(t);
  todoistWriteTimers.clear();
  pendingTodoistPayloads.clear();
  failedTodoistPayloads.clear();
}

function getPendingSourceIds(): Set<string> {
  return new Set([...pendingTodoistPayloads.keys(), ...failedTodoistPayloads.keys()]);
}

function recolor(doc: DayDoc, settings: Settings): Record<string, string> {
  return assignColors(doc.blocks, settings.taskPalette);
}

let lastLocalSaveAt = 0;

export function flushAllPendingDaySaves(): void {
  for (const date of Array.from(pendingDayDocs.keys())) {
    flushDaySave(date);
  }
}

function flushDaySave(date: string): void {
  const timer = daySaveTimers.get(date);
  if (timer) {
    clearTimeout(timer);
    daySaveTimers.delete(date);
  }
  const doc = pendingDayDocs.get(date);
  if (doc) {
    pendingDayDocs.delete(date);
    lastLocalSaveAt = Date.now();
    void api.saveDay(doc).catch(() => {
      // Non-fatal in background; next edit retries
    });
  }
}

function scheduleDaySave(doc: DayDoc): void {
  pendingDayDocs.set(doc.date, doc);
  lastLocalSaveAt = Date.now();
  const existing = daySaveTimers.get(doc.date);
  if (existing) clearTimeout(existing);
  const date = doc.date;
  daySaveTimers.set(
    date,
    setTimeout(() => {
      daySaveTimers.delete(date);
      const latest = pendingDayDocs.get(date);
      if (!latest) return;
      pendingDayDocs.delete(date);
      lastLocalSaveAt = Date.now();
      void api.saveDay(latest).catch(() => {
        // Ignore transient save error
      });
    }, 300),
  );
}

function insertBlockSplittingWork(doc: DayDoc, breakBlock: Block): DayDoc {
  const bStart = breakBlock.startMin;
  const bEnd = breakBlock.endMin;
  const nextBlocks: Block[] = [];

  for (const existing of doc.blocks) {
    // Only split/trim non-skeleton work blocks that overlap the break/snack slot
    const overlaps = existing.source !== 'skeleton' && existing.startMin < bEnd && existing.endMin > bStart;
    if (!overlaps) {
      nextBlocks.push(existing);
      continue;
    }

    if (existing.startMin < bStart && existing.endMin > bEnd) {
      // Split cleanly into [existing.startMin, bStart] + [bEnd, existing.endMin]
      nextBlocks.push({ ...existing, endMin: bStart });
      nextBlocks.push(
        createBlock({
          label: existing.label,
          startMin: bEnd,
          endMin: existing.endMin,
          color: existing.color,
          source: 'manual',
          ...(existing.projectId ? { projectId: existing.projectId } : {}),
          ...(existing.projectName ? { projectName: existing.projectName } : {}),
          ...(existing.projectColor ? { projectColor: existing.projectColor } : {}),
          ...(existing.priority !== undefined ? { priority: existing.priority } : {}),
          ...(existing.coverUrl ? { coverUrl: existing.coverUrl } : {}),
          ...(existing.lockColor ? { lockColor: true } : {}),
        }),
      );
    } else if (existing.startMin < bStart && existing.endMin <= bEnd) {
      // Trim tail
      nextBlocks.push({ ...existing, endMin: bStart });
    } else if (existing.startMin >= bStart && existing.endMin > bEnd) {
      // Trim head
      nextBlocks.push({ ...existing, startMin: bEnd });
    } else {
      // Completely covered by the break; keep as-is to avoid accidental deletion
      nextBlocks.push(existing);
    }
  }

  return addBlock({ ...doc, blocks: nextBlocks }, breakBlock);
}

function commitDoc(
  set: (partial: Partial<PlannerState>) => void,
  doc: DayDoc,
  settings: Settings,
  persist = true,
): void {
  if (persist) scheduleDaySave(doc);
  set({ doc, colorMap: recolor(doc, settings) });
}

function applyPosterColorToBlock(
  get: () => PlannerState,
  set: (partial: Partial<PlannerState>) => void,
  blockId: string,
  date: string,
  posterUrl: string | undefined,
): void {
  if (!posterUrl) return;
  void extractPaletteFromImageUrl(posterUrl).then(({ dominantColor }) => {
    const { doc, settings } = get();
    if (!doc || doc.date !== date) return;
    const target = doc.blocks.find((b) => b.id === blockId);
    if (!target) return;
    const safeColor = isNearWhiteColor(dominantColor) ? CATEGORY.relax : dominantColor;
    const nextDoc = updateBlock(doc, blockId, {
      color: safeColor,
      lockColor: true,
    });
    commitDoc(set, nextDoc, settings);
  });
}

export function todayISO(): string {
  return todayISOInZone();
}

export const usePlanner = create<PlannerState>((set, get) => {
  async function executeTodoistWrite(taskId: string, payload: ScheduleWritePayload): Promise<void> {
    try {
      const res = await api.scheduleTodoistTask(taskId, payload);
      // Only finalize if no newer write replaced this payload in-flight
      const latestPending = pendingTodoistPayloads.get(taskId);
      if (latestPending === payload) {
        pendingTodoistPayloads.delete(taskId);
      }
      failedTodoistPayloads.delete(taskId);

      set((s) => {
        const nextStatus = { ...s.taskSyncStatus, [taskId]: 'synced' as const };
        const nextErrors = { ...s.taskSyncError };
        delete nextErrors[taskId];

        const nextTasks = s.todoistTasks.map((t) => {
          if (t.id !== taskId || res.skippedRecurrence) return t;
          if (payload.action === 'schedule' && payload.date) {
            return {
              ...t,
              dueDate: payload.date,
              dueTimeMin: payload.startMin ?? t.dueTimeMin,
              hasTime: true,
              durationMin: payload.durationMin ?? t.durationMin,
            };
          }
          if (payload.action === 'clear_due') {
            return { ...t, dueDate: null, dueTimeMin: null, hasTime: false };
          }
          return { ...t, dueDate: payload.date ?? t.dueDate, dueTimeMin: null, hasTime: false };
        });

        return { taskSyncStatus: nextStatus, taskSyncError: nextErrors, todoistTasks: nextTasks };
      });
    } catch (e) {
      if (pendingTodoistPayloads.get(taskId) === payload) {
        pendingTodoistPayloads.delete(taskId);
      }
      failedTodoistPayloads.set(taskId, payload);
      const message = e instanceof Error ? e.message : 'Todoist sync failed.';
      set((s) => ({
        taskSyncStatus: { ...s.taskSyncStatus, [taskId]: 'error' },
        taskSyncError: { ...s.taskSyncError, [taskId]: message },
      }));
    }
  }

  function queueTodoistWrite(taskId: string, payload: ScheduleWritePayload, immediate = false): void {
    const existingTimer = todoistWriteTimers.get(taskId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      todoistWriteTimers.delete(taskId);
    }
    pendingTodoistPayloads.set(taskId, payload);
    failedTodoistPayloads.delete(taskId);

    set((s) => {
      const nextErrors = { ...s.taskSyncError };
      delete nextErrors[taskId];
      return {
        taskSyncStatus: { ...s.taskSyncStatus, [taskId]: 'syncing' },
        taskSyncError: nextErrors,
      };
    });

    if (immediate) {
      void executeTodoistWrite(taskId, payload);
      return;
    }

    todoistWriteTimers.set(
      taskId,
      setTimeout(() => {
        todoistWriteTimers.delete(taskId);
        const latest = pendingTodoistPayloads.get(taskId);
        if (latest) void executeTodoistWrite(taskId, latest);
      }, 1200),
    );
  }

  return {
    doc: null,
    settings: DEFAULT_SETTINGS,
    secretsStatus: DEFAULT_SECRETS_STATUS,
    selectedId: null,
    colorMap: {},
    birthdays: [],
    upcomingBirthdays: { today: [], nextWeek: [], thisMonth: [] },
    allDayEvents: [],
    calendars: [],
    todoistTasks: [],
    todoistProjects: [],
    calendarSyncing: false,
    todoistSyncing: false,
    todoistHasSynced: false,
    tvSyncing: false,
    tvAiringByDate: {},
    onAirSyncing: false,
    onAirByDate: {},
    updateInfo: null,
    checkingUpdate: false,
    updateDismissed: false,
    undoToast: null,
    bannerError: null,
    warnings: [],
    taskSyncStatus: {},
    taskSyncError: {},
    dragPreview: null,
    creator: null,
    creatorPreview: null,
    hoveredWellbeingIssueId: null,

    setDragPreview: (p) => set({ dragPreview: p }),
    setCreatorPreview: (p) => set({ creatorPreview: p }),
    setHoveredWellbeingIssueId: (id) => set({ hoveredWellbeingIssueId: id }),
    select: (id) => set({ selectedId: id }),
    dismissBannerError: () => set({ bannerError: null }),
    dismissWarnings: () => set({ warnings: [] }),

    applyBootstrapData: (data) => {
      const s = get();
      const doc = data.day ?? s.doc;
      set({
        settings: data.settings,
        secretsStatus: data.secretsStatus,
        ...(doc ? { doc, colorMap: recolor(doc, data.settings) } : {}),
      });
    },

    bootstrap: async (initialDate) => {
      const seq = ++navSeq;
      const date = initialDate ?? todayISO();
      try {
        const res = await api.bootstrap(date);
        if (seq !== navSeq) return;
        set({
          settings: res.settings,
          secretsStatus: res.secretsStatus,
          doc: res.day,
          colorMap: recolor(res.day, res.settings),
          selectedId: null,
          bannerError: null,
          birthdays: [],
          upcomingBirthdays: { today: [], nextWeek: [], thisMonth: [] },
          allDayEvents: [],
        });

        const jobs: Promise<void>[] = [];
        if (res.secretsStatus.googleConnected) jobs.push(get().syncCalendar(date));
        if (res.secretsStatus.hasTodoistToken) jobs.push(get().syncTodoist());
        if (res.secretsStatus.onAirConnected) {
          jobs.push(get().syncOnAir(date));
        } else if (res.secretsStatus.hasTmdbKey && (res.settings.tvShows ?? []).some((s) => s.mode === 'airing')) {
          jobs.push(get().syncTvDay(date));
        }
        await Promise.all(jobs);
        // Quietly prefetch Tomorrow in the background for instant day switching
        const tomorrow = addDaysISO(date, 1);
        void api.getDay(tomorrow).catch(() => {});
        if (res.secretsStatus.onAirConnected) {
          void api.syncOnAirDay(tomorrow).then((oa) => {
            set((s) => ({
              onAirByDate: { ...s.onAirByDate, [tomorrow]: { shows: oa.shows, movies: oa.movies } },
            }));
          }).catch(() => {});
        }
      } catch (e) {
        if (seq !== navSeq) return;
        set({ bannerError: e instanceof Error ? e.message : 'Failed to load planner.' });
      }
    },

    refreshCurrentDayFromServer: async (opts) => {
      const currentDoc = get().doc;
      if (!currentDoc) return;
      const date = currentDoc.date;
      if (!opts?.force && (pendingDayDocs.has(date) || Date.now() - lastLocalSaveAt < 1200)) {
        return;
      }
      try {
        const res = await api.bootstrap(date);
        // Only apply if user is still viewing the same date and hasn't started editing in the meantime
        if (get().doc?.date !== date || pendingDayDocs.has(date)) return;
        set({
          doc: res.day,
          settings: res.settings,
          secretsStatus: res.secretsStatus,
          colorMap: recolor(res.day, res.settings),
        });
      } catch {
        // Ignore transient network errors during background sync
      }
    },

    openDate: async (date) => {
      const prev = get().doc;
      if (prev && prev.date !== date) {
        flushDaySave(prev.date);
      }
      const seq = ++navSeq;
      set({
        selectedId: null,
        birthdays: [],
        upcomingBirthdays: { today: [], nextWeek: [], thisMonth: [] },
        allDayEvents: [],
        creator: null,
        creatorPreview: null,
        bannerError: null,
      });
      try {
        const loaded = await api.getDay(date);
        if (seq !== navSeq) return;
        const { settings, todoistTasks, secretsStatus } = get();
        const reconciled = todoistTasks.length > 0
          ? reconcileTodoistDay(loaded, todoistTasks, { pendingSourceIds: getPendingSourceIds() })
          : loaded;
        commitDoc(set, reconciled, settings, reconciled !== loaded);

        const jobs: Promise<void>[] = [];
        if (secretsStatus.googleConnected) jobs.push(get().syncCalendar(date));
        if (secretsStatus.hasTodoistToken) jobs.push(get().syncTodoist());
        if (secretsStatus.onAirConnected) {
          jobs.push(get().syncOnAir(date));
        } else if (secretsStatus.hasTmdbKey && (settings.tvShows ?? []).some((s) => s.mode === 'airing')) {
          jobs.push(get().syncTvDay(date));
        }
        await Promise.all(jobs);
        // Quietly prefetch Tomorrow in the background for instant day switching
        const tomorrow = addDaysISO(date, 1);
        void api.getDay(tomorrow).catch(() => {});
        if (secretsStatus.onAirConnected && !get().onAirByDate[tomorrow]) {
          void api.syncOnAirDay(tomorrow).then((oa) => {
            set((s) => ({
              onAirByDate: { ...s.onAirByDate, [tomorrow]: { shows: oa.shows, movies: oa.movies } },
            }));
          }).catch(() => {});
        }
      } catch (e) {
        if (seq !== navSeq) return;
        set({ bannerError: e instanceof Error ? e.message : `Could not open ${date}.` });
      }
    },

    syncCalendar: async (targetDate) => {
      const { doc, secretsStatus } = get();
      if (!secretsStatus.googleConnected) return;
      const date = targetDate ?? doc?.date;
      if (!date) return;
      const startSeq = navSeq;
      set({ calendarSyncing: true });
      try {
        const res = await api.syncCalendarDay(date, getBrowserTimeZone());
        if (startSeq !== navSeq) {
          set({ calendarSyncing: false });
          return;
        }
        const cur = get().doc;
        if (!cur || cur.date !== date) {
          set({ calendarSyncing: false });
          return;
        }
        // Pull freshest server doc first so background Calendar sync never overwrites edits from Phone/TV
        let baseDoc = cur;
        if (!pendingDayDocs.has(date)) {
          try {
            const latest = await api.getDay(date);
            if (startSeq !== navSeq || get().doc?.date !== date) {
              set({ calendarSyncing: false });
              return;
            }
            if (!pendingDayDocs.has(date)) baseDoc = latest;
          } catch {
            // Fall back to in-memory doc if server fetch fails
          }
        }
        const nextDoc = reconcileCalendarBlocks(baseDoc, res.timedEvents);
        const blocksChanged = JSON.stringify(nextDoc.blocks) !== JSON.stringify(baseDoc.blocks);
        commitDoc(set, nextDoc, get().settings, blocksChanged);
        set((s) => ({
          calendarSyncing: false,
          birthdays: res.birthdays,
          upcomingBirthdays: res.upcomingBirthdays ?? { today: res.birthdays, nextWeek: [], thisMonth: [] },
          allDayEvents: res.allDayEvents,
          warnings: res.warnings.length > 0 ? [...new Set([...s.warnings, ...res.warnings])] : s.warnings,
        }));
      } catch (e) {
        if (startSeq !== navSeq) return;
        set({
          calendarSyncing: false,
          bannerError: e instanceof Error ? e.message : 'Google Calendar sync failed.',
        });
      }
    },

    syncTodoist: async () => {
      const { secretsStatus } = get();
      if (!secretsStatus.hasTodoistToken) return;
      const startSeq = navSeq;
      set({ todoistSyncing: true });
      try {
        const res = await api.syncTodoist(getBrowserTimeZone());
        if (startSeq !== navSeq) {
          set({ todoistSyncing: false });
          return;
        }
        const cur = get().doc;
        set((s) => ({
          todoistSyncing: false,
          todoistHasSynced: true,
          todoistTasks: res.tasks,
          todoistProjects: res.projects,
          secretsStatus: res.detectedUserId
            ? { ...s.secretsStatus, todoistUserIdDetected: res.detectedUserId }
            : s.secretsStatus,
          warnings: res.warnings.length > 0 ? [...new Set([...s.warnings, ...res.warnings])] : s.warnings,
        }));
        if (cur) {
          let baseDoc = cur;
          if (!pendingDayDocs.has(cur.date)) {
            try {
              const latest = await api.getDay(cur.date);
              if (startSeq === navSeq && get().doc?.date === cur.date && !pendingDayDocs.has(cur.date)) {
                baseDoc = latest;
              }
            } catch {
              // Fall back to in-memory doc
            }
          }
          const nextDoc = reconcileTodoistDay(baseDoc, res.tasks, { pendingSourceIds: getPendingSourceIds() });
          const blocksChanged = JSON.stringify(nextDoc.blocks) !== JSON.stringify(baseDoc.blocks);
          commitDoc(set, nextDoc, get().settings, blocksChanged);
        }
      } catch (e) {
        if (startSeq !== navSeq) return;
        const lang = get().settings.language === 'en' ? 'en' : 'cs';
        const tr = MESSAGES[lang];
        const raw = e instanceof Error ? e.message : '';
        let bannerError = raw || tr.todoistSyncFailedError;
        if (/could not reach todoist/i.test(raw) || /failed to fetch/i.test(raw) || /network/i.test(raw)) {
          bannerError = tr.todoistUnreachableError;
        } else if (/rejected the api token/i.test(raw)) {
          bannerError = tr.todoistTokenRejectedError;
        } else if (!raw) {
          bannerError = tr.todoistSyncFailedError;
        }
        set({
          todoistSyncing: false,
          bannerError,
        });
      }
    },

    syncTvDay: async (targetDate) => {
      const { doc, settings, secretsStatus } = get();
      const date = targetDate ?? doc?.date;
      if (!date) return;
      const hasAiring = (settings.tvShows ?? []).some((s) => s.mode === 'airing' && s.status !== 'waiting');
      if (!secretsStatus.hasTmdbKey || !hasAiring) {
        set((s) => {
          if (!s.tvAiringByDate[date]) return s;
          const next = { ...s.tvAiringByDate };
          delete next[date];
          return { tvAiringByDate: next, tvSyncing: false };
        });
        return;
      }
      const startSeq = navSeq;
      set({ tvSyncing: true });
      try {
        const res = await api.syncTvDay(date);
        if (startSeq !== navSeq) {
          set({ tvSyncing: false });
          return;
        }
        set((s) => ({
          tvSyncing: false,
          tvAiringByDate: { ...s.tvAiringByDate, [date]: res.items },
          warnings: res.warnings.length > 0 ? [...new Set([...s.warnings, ...res.warnings])] : s.warnings,
        }));
      } catch (e) {
        if (startSeq !== navSeq) return;
        set({
          tvSyncing: false,
          bannerError: e instanceof Error ? e.message : 'TV schedule sync failed.',
        });
      }
    },

    syncOnAir: async (targetDate) => {
      const { doc, secretsStatus } = get();
      if (!secretsStatus.onAirConnected) return;
      const date = targetDate ?? doc?.date;
      if (!date) return;
      const startSeq = navSeq;
      set({ onAirSyncing: true });
      try {
        const res = await api.syncOnAirDay(date);
        if (startSeq !== navSeq) {
          set({ onAirSyncing: false });
          return;
        }
        set((s) => ({
          onAirSyncing: false,
          onAirByDate: { ...s.onAirByDate, [date]: { shows: res.shows, movies: res.movies } },
          warnings: res.warnings.length > 0 ? [...new Set([...s.warnings, ...res.warnings])] : s.warnings,
        }));
      } catch (e) {
        if (startSeq !== navSeq) return;
        set({
          onAirSyncing: false,
          bannerError: e instanceof Error ? e.message : 'On Air sync failed.',
        });
      }
    },

    connectOnAir: async (input) => {
      try {
        const res = await api.connectOnAir(input);
        set({ secretsStatus: res.secretsStatus, bannerError: null });
        const curDate = get().doc?.date;
        if (curDate) {
          void get().syncOnAir(curDate);
        }
        return true;
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Could not connect to On Air.' });
        return false;
      }
    },

    disconnectOnAir: async () => {
      try {
        const secretsStatus = await api.disconnectOnAir();
        set({ secretsStatus, onAirByDate: {}, bannerError: null });
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Could not disconnect On Air.' });
      }
    },

    updateOnAirUrls: async (input) => {
      try {
        const secretsStatus = await api.updateOnAirUrls(input);
        set({ secretsStatus, bannerError: null });
        const curDate = get().doc?.date;
        if (curDate && secretsStatus.onAirConnected) {
          void get().syncOnAir(curDate);
        }
        return true;
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Could not update On Air URLs.' });
        return false;
      }
    },

    checkForUpdate: async (force = false) => {
      set({ checkingUpdate: true });
      try {
        const updateInfo = await api.checkForUpdate(force);
        set({
          updateInfo,
          checkingUpdate: false,
          ...(force ? { updateDismissed: false } : {}),
        });
      } catch {
        set({ checkingUpdate: false });
      }
    },

    dismissUpdateBanner: () => set({ updateDismissed: true }),

    dismissUndoToast: () => set({ undoToast: null }),

    undoLastDelete: () => {
      const { undoToast, doc, settings } = get();
      if (!undoToast || !doc || doc.date !== undoToast.date) {
        set({ undoToast: null });
        return;
      }
      let nextDoc = doc.blocks.some((b) => b.id === undoToast.block.id)
        ? doc
        : addBlock(doc, undoToast.block);
      if (undoToast.removedMovie) {
        const already = (nextDoc.movies ?? []).some((m) => m.id === undoToast.removedMovie!.id);
        if (!already) {
          nextDoc = { ...nextDoc, movies: [...(nextDoc.movies ?? []), undoToast.removedMovie] };
        }
      }
      commitDoc(set, nextDoc, settings);
      set({ undoToast: null, selectedId: undoToast.block.id });
    },

    loadCalendarsList: async () => {
      const { secretsStatus } = get();
      if (!secretsStatus.googleConnected) return;
      try {
        const res = await api.listCalendars();
        set({ calendars: res.calendars });
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Could not list Google calendars.' });
      }
    },

    addManualBlock: (at, label = 'New') => {
      const { doc, settings } = get();
      if (!doc) return;
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const dur = clamp(snapMinutes(at.durMin ?? 15), MIN_BLOCK, dayEnd - dayStart);
      const startMin = clamp(snapMinutes(at.startMin), dayStart, dayEnd - dur);
      const probe = createBlock({
        label,
        startMin,
        endMin: startMin + dur,
        color: settings.taskPalette[0],
        source: 'manual',
      });
      const detectedKind = classifyBlock(probe);
      const semanticColor =
        detectedKind === 'food'
          ? CATEGORY.meal
          : detectedKind === 'break'
            ? CATEGORY.relax
            : settings.taskPalette[0];
      const block = { ...probe, color: semanticColor };
      commitDoc(set, addBlock(doc, block), settings);
      set({ selectedId: null });
    },

    placeBookOnGrid: (book, rawStartMin) => {
      const { doc, settings } = get();
      if (!doc) return;
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const dur = Math.min(15, dayEnd - dayStart);
      const snappedStart = clamp(snapMinutes(rawStartMin), dayStart, dayEnd - dur);
      const safeColor = isNearWhiteColor(book.dominantColor) ? CATEGORY.relax : book.dominantColor;

      // If dropped onto an existing manual block, convert/color it with the book cover & dominant color
      const existingManual = doc.blocks.find(
        (b) => b.source === 'manual' && snappedStart >= b.startMin && snappedStart < b.endMin,
      );
      if (existingManual) {
        const nextDoc = updateBlock(doc, existingManual.id, {
          color: safeColor,
          lockColor: true,
          ...(book.coverUrl ? { coverUrl: book.coverUrl } : {}),
          sourceId: `book:${book.id}`,
        });
        commitDoc(set, nextDoc, settings);
        set({ selectedId: null });
        return;
      }

      const block = createBlock({
        label: book.title,
        startMin: snappedStart,
        endMin: snappedStart + dur,
        color: safeColor,
        lockColor: true,
        ...(book.coverUrl ? { coverUrl: book.coverUrl } : {}),
        source: 'manual',
        sourceId: `book:${book.id}`,
      });
      commitDoc(set, addBlock(doc, block), settings);
      set({ selectedId: null });
    },

    scheduleMovieOnGrid: (movie, rawStartMin) => {
      const { doc, settings } = get();
      if (!doc) return;
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const durRaw = Math.round((movie.runtimeMin || 120) / 15) * 15;
      const dur = clamp(durRaw, Math.min(30, dayEnd - dayStart), dayEnd - dayStart);
      const startMin = rawStartMin !== undefined
        ? clamp(snapMinutes(rawStartMin), dayStart, dayEnd - dur)
        : findWatchSlot(doc, dur, 'evening', settings.tvDefaultTimes);
      const movieKey = movie.onAirItemId ? `onair:${movie.onAirItemId}` : String(movie.tmdbId);
      const movieSourceId = `movie:${movieKey}`;
      const posterUrl = movie.posterUrl
        ?? (movie.posterPath ? `/api/tmdb/poster?path=${encodeURIComponent(movie.posterPath)}` : undefined);

      const existingBlock = doc.blocks.find((b) => b.sourceId === movieSourceId);
      if (existingBlock && rawStartMin !== undefined) {
        const existingDur = Math.max(15, existingBlock.endMin - existingBlock.startMin);
        const movedStart = clamp(snapMinutes(rawStartMin), dayStart, dayEnd - existingDur);
        commitDoc(set, moveBlock(doc, existingBlock.id, { startMin: movedStart }), settings);
        set({ selectedId: null });
        return;
      }
      const createdBlock = existingBlock
        ? null
        : createBlock({
            label: movie.title,
            startMin,
            endMin: startMin + dur,
            color: CATEGORY.relax,
            ...(posterUrl ? { coverUrl: posterUrl } : {}),
            source: 'manual',
            sourceId: movieSourceId,
          });
      let nextDoc = createdBlock ? addBlock(doc, createdBlock) : doc;

      const entry: DayMovieItem = {
        id: movie.id ?? `movie-${movieKey}`,
        tmdbId: movie.tmdbId,
        title: movie.title,
        posterPath: movie.posterPath,
        ...(posterUrl ? { posterUrl } : {}),
        ...(movie.onAirItemId ? { onAirItemId: movie.onAirItemId } : {}),
        runtimeMin: movie.runtimeMin || 120,
        ...(movie.releaseYear !== undefined ? { releaseYear: movie.releaseYear } : {}),
      };
      const prevMovies = (nextDoc.movies ?? []).filter((m) =>
        movie.onAirItemId ? m.onAirItemId !== movie.onAirItemId : m.tmdbId !== movie.tmdbId,
      );
      nextDoc = { ...nextDoc, movies: [...prevMovies, entry] };
      commitDoc(set, nextDoc, settings);
      set({ selectedId: null });
      if (createdBlock) {
        applyPosterColorToBlock(get, set, createdBlock.id, doc.date, posterUrl);
      }
    },

    removeDayMovie: (movie) => {
      const { doc, settings } = get();
      if (!doc) return;
      const onAirItemId = typeof movie === 'number' ? undefined : movie.onAirItemId;
      const tmdbId = typeof movie === 'number' ? movie : movie.tmdbId;
      const movieSourceId = onAirItemId ? `movie:onair:${onAirItemId}` : `movie:${tmdbId}`;
      const nextDoc: DayDoc = {
        ...doc,
        blocks: doc.blocks.filter((b) => b.sourceId !== movieSourceId),
        movies: (doc.movies ?? []).filter((m) =>
          onAirItemId ? m.onAirItemId !== onAirItemId : m.tmdbId !== tmdbId,
        ),
      };
      commitDoc(set, nextDoc, settings);
      set({ selectedId: null });
    },

    scheduleTvShowOnGrid: (item, rawStartMin) => {
      const { doc, settings } = get();
      if (!doc) return;
      const tod = item.preferredTimeOfDay ?? 'evening';
      const tvSourceId =
        (item.slotCountOnDay ?? 1) > 1 ? `tv:${item.showId}:${tod}` : `tv:${item.showId}`;
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const existing = doc.blocks.find((b) => b.sourceId === tvSourceId);
      if (existing) {
        if (rawStartMin !== undefined) {
          const existingDur = Math.max(15, existing.endMin - existing.startMin);
          const movedStart = clamp(snapMinutes(rawStartMin), dayStart, dayEnd - existingDur);
          commitDoc(set, moveBlock(doc, existing.id, { startMin: movedStart }), settings);
          set({ selectedId: null });
        } else {
          set({ selectedId: existing.id });
        }
        return;
      }
      const dur = clamp(snapMinutes(item.runtimeMin || 45), Math.min(15, dayEnd - dayStart), dayEnd - dayStart);
      const startMin = rawStartMin !== undefined
        ? clamp(snapMinutes(rawStartMin), dayStart, dayEnd - dur)
        : findWatchSlot(doc, dur, tod, settings.tvDefaultTimes);
      const label = item.episodeCode ? `${item.name} · ${item.episodeCode}` : item.name;
      const block = createBlock({
        label,
        startMin,
        endMin: startMin + dur,
        color: CATEGORY.relax,
        ...(item.posterUrl ? { coverUrl: item.posterUrl } : {}),
        source: 'manual',
        sourceId: tvSourceId,
      });
      commitDoc(set, addBlock(doc, block), settings);
      set({ selectedId: null });
      applyPosterColorToBlock(get, set, block.id, doc.date, item.posterUrl ?? undefined);
    },

    insertWellbeingFix: (fix) => {
      const { doc, settings } = get();
      if (!doc) return;
      const isEnglish = settings.language === 'en';
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const dur = clamp(snapMinutes(fix.durationMin ?? 15), MIN_BLOCK, dayEnd - dayStart);
      const startMin = clamp(snapMinutes(fix.startMin), dayStart, dayEnd - dur);
      const defaultLabel =
        fix.fixKind === 'snack'
          ? isEnglish
            ? 'Snack'
            : 'Svačina'
          : isEnglish
            ? 'Break'
            : 'Pauza';
      const block = createBlock({
        label: fix.label ?? defaultLabel,
        startMin,
        endMin: startMin + dur,
        color: fix.fixKind === 'snack' ? CATEGORY.meal : CATEGORY.relax,
        source: 'manual',
      });
      commitDoc(set, insertBlockSplittingWork(doc, block), settings);
      set({ selectedId: null, hoveredWellbeingIssueId: null });
    },

    dismissWellbeingIssue: (issueId) => {
      const { doc, settings } = get();
      if (!doc) return;
      const prev = doc.dismissedWellbeingIds ?? [];
      if (prev.includes(issueId)) return;
      commitDoc(set, { ...doc, dismissedWellbeingIds: [...prev, issueId] }, settings);
      set({ hoveredWellbeingIssueId: null });
    },

    restoreDismissedWellbeingIssues: () => {
      const { doc, settings } = get();
      if (!doc || !doc.dismissedWellbeingIds?.length) return;
      commitDoc(set, { ...doc, dismissedWellbeingIds: [] }, settings);
    },

    fixAllWellbeingIssues: () => {
      const { doc, settings } = get();
      if (!doc) return;
      const isEnglish = settings.language === 'en';
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      let curDoc = doc;
      const seenSlots = new Set<string>();

      for (let step = 0; step < 12; step++) {
        const report = analyzeWellbeing(curDoc, settings.wellbeing);
        // Prefer fixing snacks first because a snack block also resets any overlapping work streak!
        const nextIssue =
          report.issues.find((i) => i.fixKind === 'snack') ?? report.issues[0];
        if (!nextIssue) break;
        const dur = clamp(snapMinutes(nextIssue.suggestedDurationMin), MIN_BLOCK, dayEnd - dayStart);
        const startMin = clamp(snapMinutes(nextIssue.suggestedStartMin), dayStart, dayEnd - dur);
        const slotKey = `${nextIssue.fixKind}:${startMin}`;
        if (seenSlots.has(slotKey)) break;
        seenSlots.add(slotKey);

        const label =
          nextIssue.fixKind === 'snack'
            ? isEnglish
              ? 'Snack'
              : 'Svačina'
            : isEnglish
              ? 'Break'
              : 'Pauza';
        const block = createBlock({
          label,
          startMin,
          endMin: startMin + dur,
          color: nextIssue.fixKind === 'snack' ? CATEGORY.meal : CATEGORY.relax,
          source: 'manual',
        });
        curDoc = insertBlockSplittingWork(curDoc, block);
      }

      if (curDoc !== doc) {
        commitDoc(set, curDoc, settings);
        set({ selectedId: null, hoveredWellbeingIssueId: null });
      }
    },

    openCreator: (arg) => {
      const { doc, creator } = get();
      if (!doc) return;
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const opts = typeof arg === 'number' ? { startMin: arg } : (arg ?? {});
      const startMin = clamp(snapMinutes(opts.startMin ?? dayStart), dayStart, dayEnd - MIN_BLOCK);
      const durationMin = clamp(snapMinutes(opts.durationMin ?? 30), MIN_BLOCK, dayEnd - startMin);
      const nextSession = (creator?.sessionKey ?? 0) + 1;
      set({
        creator: {
          sessionKey: nextSession,
          startMin,
          durationMin,
          anchorRect: opts.anchorRect ?? null,
        },
        creatorPreview: { startMin, durMin: durationMin },
      });
    },

    commitCreator: async (input) => {
      const { doc, secretsStatus, settings, creator } = get();
      if (!doc) {
        set({ creator: null, creatorPreview: null });
        return;
      }
      const label = input.label.trim();
      if (!label) {
        if (!input.keepOpenForNext) set({ creator: null, creatorPreview: null });
        return;
      }

      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const startMin = clamp(snapMinutes(input.startMin), dayStart, dayEnd - MIN_BLOCK);
      const durMin = clamp(snapMinutes(input.durationMin), MIN_BLOCK, dayEnd - startMin);

      if (input.keepOpenForNext) {
        const nextStart = Math.min(dayEnd - MIN_BLOCK, startMin + durMin);
        const nextDur = Math.min(30, dayEnd - nextStart);
        set({
          creator: {
            sessionKey: (creator?.sessionKey ?? 0) + 1,
            startMin: nextStart,
            durationMin: nextDur,
            anchorRect: creator?.anchorRect ?? null,
          },
          creatorPreview: { startMin: nextStart, durMin: nextDur },
        });
      } else {
        set({ creator: null, creatorPreview: null });
      }

      if (!input.addToTodoist || !secretsStatus.hasTodoistToken) {
        get().addManualBlock({ startMin, durMin }, label);
        return;
      }

      if (input.projectId) {
        recordProjectUsage(input.projectId);
      }

      const tempId = nanoid();
      const targetDate = doc.date;
      const optimistic = createBlock({
        id: tempId,
        label,
        startMin,
        endMin: startMin + durMin,
        color: settings.taskPalette[0],
        source: 'manual',
      });
      commitDoc(set, addBlock(doc, optimistic), settings);
      set({ selectedId: null });

      try {
        const { task } = await api.createTodoistTask({
          content: label,
          projectId: input.projectId,
          priority: input.priority,
          date: targetDate,
          startMin,
          durationMin: durMin,
        });
        const cur = get().doc;
        const currentBlock = cur && cur.date === targetDate
          ? cur.blocks.find((b) => b.id === tempId)
          : undefined;
        if (cur && cur.date === targetDate && currentBlock) {
          const upgraded = {
            ...cur,
            blocks: cur.blocks.map((b) =>
              b.id === tempId
                ? {
                    ...b,
                    id: `td:${task.id}`,
                    source: 'todoist' as const,
                    sourceId: task.id,
                    label: task.content,
                    priority: task.priority,
                    projectId: task.projectId,
                    projectName: task.projectName,
                    projectColor: task.projectColor,
                    isRecurring: task.isRecurring,
                  }
                : b,
            ),
          };
          commitDoc(set, upgraded, get().settings);
        }
        set((s) => ({
          todoistTasks: [...s.todoistTasks, task],
          taskSyncStatus: { ...s.taskSyncStatus, [task.id]: 'synced' },
        }));
        if (currentBlock && (currentBlock.startMin !== startMin || currentBlock.endMin !== startMin + durMin)) {
          queueTodoistWrite(task.id, {
            action: 'schedule',
            date: targetDate,
            startMin: currentBlock.startMin,
            durationMin: currentBlock.endMin - currentBlock.startMin,
            isRecurring: task.isRecurring,
          });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Todoist task creation failed.';
        set({ bannerError: `Added block to sheet, but failed to create in Todoist: ${msg}` });
      }
    },

    cancelCreator: () => set({ creator: null, creatorPreview: null }),

    move: (id, to) => {
      const { doc, settings } = get();
      if (!doc) return;
      const target = doc.blocks.find((b) => b.id === id);
      if (!target || target.source === 'calendar') return;

      const bounds = { minStart: doc.startHour * 60, maxEnd: (doc.endHour + 1) * 60 };
      const next = moveBlock(doc, id, to, bounds);
      const updated = next.blocks.find((b) => b.id === id);
      if (updated && updated.startMin === target.startMin && updated.endMin === target.endMin) return;

      commitDoc(set, next, settings);

      if (updated && updated.source === 'todoist' && updated.sourceId && !updated.completed && get().secretsStatus.hasTodoistToken) {
        queueTodoistWrite(updated.sourceId, {
          action: 'schedule',
          date: next.date,
          startMin: updated.startMin,
          durationMin: updated.endMin - updated.startMin,
          isRecurring: updated.isRecurring,
        });
      }
    },

    resize: (id, edges) => {
      const { doc, settings } = get();
      if (!doc) return;
      const target = doc.blocks.find((b) => b.id === id);
      if (!target || target.source === 'calendar') return;

      const bounds = { minStart: doc.startHour * 60, maxEnd: (doc.endHour + 1) * 60 };
      const next = resizeBlock(doc, id, edges, bounds);
      const updated = next.blocks.find((b) => b.id === id);
      if (updated && updated.startMin === target.startMin && updated.endMin === target.endMin) return;

      commitDoc(set, next, settings);

      if (updated && updated.source === 'todoist' && updated.sourceId && !updated.completed && get().secretsStatus.hasTodoistToken) {
        queueTodoistWrite(updated.sourceId, {
          action: 'schedule',
          date: next.date,
          startMin: updated.startMin,
          durationMin: updated.endMin - updated.startMin,
          isRecurring: updated.isRecurring,
        });
      }
    },

    edit: (id, patch) => {
      const { doc, settings } = get();
      if (!doc) return;
      const target = doc.blocks.find((b) => b.id === id);
      if (!target || target.source === 'calendar') return;
      commitDoc(set, updateBlock(doc, id, patch), settings);
    },

    remove: (id) => {
      const { doc, settings } = get();
      if (!doc) return;
      const target = doc.blocks.find((b) => b.id === id);
      if (!target) return;
      if (target.source === 'calendar') {
        get().hideCalendarEventForDay(id);
        return;
      }
      if (target.source === 'todoist' && target.sourceId && !target.completed) {
        get().hideTodoistTaskForDay(target.sourceId);
        return;
      }
      let nextDoc = deleteBlock(doc, id);
      let removedMovie: DayMovieItem | undefined;
      if (target.sourceId?.startsWith('movie:')) {
        const movieKey = target.sourceId.slice(6);
        const tmdbId = Number(movieKey);
        if (nextDoc.movies?.length) {
          removedMovie = nextDoc.movies.find((m) =>
            movieKey.startsWith('onair:')
              ? `onair:${m.onAirItemId}` === movieKey
              : Number.isFinite(tmdbId) && m.tmdbId === tmdbId,
          );
          if (removedMovie) {
            nextDoc = {
              ...nextDoc,
              movies: nextDoc.movies.filter((m) => m !== removedMovie),
            };
          }
        }
      }
      commitDoc(set, nextDoc, settings);
      set({
        selectedId: null,
        undoToast: { label: target.label, date: doc.date, block: target, removedMovie },
      });
    },

    promoteBlockToTodoist: async (blockId, opts) => {
      const { doc, secretsStatus } = get();
      if (!doc || !secretsStatus.hasTodoistToken) return;
      const target = doc.blocks.find((b) => b.id === blockId);
      if (!target || target.source !== 'manual') return;

      const targetDate = doc.date;
      const origStart = target.startMin;
      const origDur = target.endMin - target.startMin;

      if (opts?.projectId) {
        recordProjectUsage(opts.projectId);
      }

      try {
        const { task } = await api.createTodoistTask({
          content: target.label,
          projectId: opts?.projectId || undefined,
          priority: opts?.priority,
          date: targetDate,
          startMin: origStart,
          durationMin: origDur,
        });
        const cur = get().doc;
        const currentBlock = cur && cur.date === targetDate
          ? cur.blocks.find((b) => b.id === blockId)
          : undefined;
        if (cur && cur.date === targetDate && currentBlock) {
          const upgraded = {
            ...cur,
            blocks: cur.blocks.map((b) =>
              b.id === blockId
                ? {
                    ...b,
                    id: `td:${task.id}`,
                    source: 'todoist' as const,
                    sourceId: task.id,
                    label: task.content,
                    priority: task.priority,
                    projectId: task.projectId,
                    projectName: task.projectName,
                    projectColor: task.projectColor,
                    isRecurring: task.isRecurring,
                  }
                : b,
            ),
          };
          commitDoc(set, upgraded, get().settings);
        }
        set((s) => ({
          selectedId: s.selectedId === blockId ? null : s.selectedId,
          todoistTasks: [...s.todoistTasks, task],
          taskSyncStatus: { ...s.taskSyncStatus, [task.id]: 'synced' },
        }));
        if (currentBlock && (currentBlock.startMin !== origStart || currentBlock.endMin !== origStart + origDur)) {
          queueTodoistWrite(task.id, {
            action: 'schedule',
            date: targetDate,
            startMin: currentBlock.startMin,
            durationMin: currentBlock.endMin - currentBlock.startMin,
            isRecurring: task.isRecurring,
          });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Todoist task creation failed.';
        set({ bannerError: `Failed to add block to Todoist: ${msg}` });
      }
    },

    scheduleTaskOnGrid: (taskId, preferredStartMin) => {
      const { doc, settings, todoistTasks, secretsStatus } = get();
      if (!doc) return;
      const task = todoistTasks.find((t) => t.id === taskId);
      if (!task) return;

      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const dur = clamp(snapMinutes(task.durationMin ?? 15), MIN_BLOCK, dayEnd - dayStart);
      const startMin = preferredStartMin != null
        ? clamp(snapMinutes(preferredStartMin), dayStart, dayEnd - dur)
        : findNextFreeSlot(doc, dur);

      const existing = doc.blocks.find((b) => b.source === 'todoist' && b.sourceId === taskId);
      let nextDoc: DayDoc;
      if (existing) {
        nextDoc = {
          ...doc,
          blocks: doc.blocks.map((b) =>
            b.id === existing.id ? { ...b, startMin, endMin: startMin + dur } : b,
          ),
        };
      } else {
        const newBlock = createBlock({
          id: `td:${taskId}`,
          label: task.content,
          startMin,
          endMin: startMin + dur,
          color: settings.taskPalette[0],
          source: 'todoist',
          sourceId: taskId,
          isRecurring: task.isRecurring,
          priority: task.priority,
          projectId: task.projectId,
          projectName: task.projectName,
          projectColor: task.projectColor,
        });
        nextDoc = {
          ...doc,
          blocks: [...doc.blocks, newBlock],
          hiddenTodoistIds: doc.hiddenTodoistIds.filter((id) => id !== taskId),
        };
      }

      commitDoc(set, nextDoc, settings);
      set({ selectedId: null });

      if (secretsStatus.hasTodoistToken) {
        queueTodoistWrite(taskId, {
          action: 'schedule',
          date: doc.date,
          startMin,
          durationMin: dur,
          isRecurring: task.isRecurring,
        });
      }
    },

    unscheduleTodoistBlock: (blockId) => {
      const { doc, settings, secretsStatus } = get();
      if (!doc) return;
      const block = doc.blocks.find((b) => b.id === blockId && b.source === 'todoist');
      if (!block) return;

      const nextDoc = deleteBlock(doc, blockId);
      commitDoc(set, nextDoc, settings);
      set({ selectedId: null });

      if (block.sourceId) {
        set((s) => ({
          todoistTasks: s.todoistTasks.map((t) =>
            t.id === block.sourceId && !t.isRecurring ? { ...t, dueDate: doc.date, dueTimeMin: null, hasTime: false } : t,
          ),
        }));
        if (secretsStatus.hasTodoistToken) {
          queueTodoistWrite(
            block.sourceId,
            {
              action: 'unschedule',
              date: doc.date,
              isRecurring: block.isRecurring,
            },
            true,
          );
        }
      }
    },

    deferTodoistTask: (taskId, targetDate) => {
      const { doc, settings, todoistTasks, secretsStatus } = get();
      if (!doc) return;
      const task = todoistTasks.find((t) => t.id === taskId);
      const nextDate = targetDate === undefined ? addDaysISO(doc.date, 1) : targetDate;

      if (task?.isRecurring) {
        // Protect recurrence: hide locally on this sheet instead of mutating Todoist due rule
        get().hideTodoistTaskForDay(taskId);
        return;
      }

      const nextDoc: DayDoc = {
        ...doc,
        blocks: doc.blocks.filter((b) => !(b.source === 'todoist' && b.sourceId === taskId)),
        hiddenTodoistIds: doc.hiddenTodoistIds.filter((id) => id !== taskId),
      };
      commitDoc(set, nextDoc, settings);
      set((s) => ({
        selectedId: s.selectedId === `td:${taskId}` ? null : s.selectedId,
        todoistTasks: s.todoistTasks.map((t) =>
          t.id === taskId ? { ...t, dueDate: nextDate, dueTimeMin: null, hasTime: false } : t,
        ),
      }));

      if (secretsStatus.hasTodoistToken) {
        if (nextDate === null) {
          queueTodoistWrite(taskId, { action: 'clear_due', isRecurring: false }, true);
        } else {
          queueTodoistWrite(taskId, { action: 'defer', date: nextDate, isRecurring: false }, true);
        }
      }
    },

    hideTodoistTaskForDay: (taskId) => {
      const { doc, settings } = get();
      if (!doc) return;
      const hidden = doc.hiddenTodoistIds.includes(taskId)
        ? doc.hiddenTodoistIds
        : [...doc.hiddenTodoistIds, taskId];
      const nextDoc: DayDoc = {
        ...doc,
        blocks: doc.blocks.filter((b) => !(b.source === 'todoist' && b.sourceId === taskId)),
        hiddenTodoistIds: hidden,
      };
      commitDoc(set, nextDoc, settings);
      set({ selectedId: null });
    },

    unhideTodoistTaskForDay: (taskId) => {
      const { doc, settings } = get();
      if (!doc) return;
      const nextDoc: DayDoc = {
        ...doc,
        hiddenTodoistIds: doc.hiddenTodoistIds.filter((id) => id !== taskId),
      };
      commitDoc(set, nextDoc, settings);
    },

    hideCalendarEventForDay: (eventBlockId) => {
      const { doc, settings } = get();
      if (!doc) return;
      const hidden = doc.hiddenCalendarEventIds.includes(eventBlockId)
        ? doc.hiddenCalendarEventIds
        : [...doc.hiddenCalendarEventIds, eventBlockId];
      const nextDoc: DayDoc = {
        ...doc,
        blocks: doc.blocks.filter((b) => b.id !== eventBlockId),
        hiddenCalendarEventIds: hidden,
      };
      commitDoc(set, nextDoc, settings);
      set({ selectedId: null });
    },

    completeTodoistTask: async (taskId) => {
      const { secretsStatus, doc, settings, todoistTasks } = get();
      if (!secretsStatus.hasTodoistToken) return;

      const existingTimer = todoistWriteTimers.get(taskId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        todoistWriteTimers.delete(taskId);
      }
      pendingTodoistPayloads.delete(taskId);
      failedTodoistPayloads.delete(taskId);

      const snapshotTask = todoistTasks.find((t) => t.id === taskId) ?? null;
      const originDate = doc?.date;
      const snapshotBlock = doc?.blocks.find((b) => b.source === 'todoist' && b.sourceId === taskId) ?? null;

      set((s) => {
        const nextStatus = { ...s.taskSyncStatus };
        delete nextStatus[taskId];
        const nextErrors = { ...s.taskSyncError };
        delete nextErrors[taskId];
        return {
          todoistTasks: s.todoistTasks.filter((t) => t.id !== taskId),
          selectedId: s.selectedId === `td:${taskId}` ? null : s.selectedId,
          taskSyncStatus: nextStatus,
          taskSyncError: nextErrors,
        };
      });
      if (doc && snapshotBlock) {
        const nextDoc: DayDoc = {
          ...doc,
          blocks: doc.blocks.map((b) =>
            b.source === 'todoist' && b.sourceId === taskId
              ? { ...b, completed: true }
              : b,
          ),
        };
        commitDoc(set, nextDoc, settings);
      }

      try {
        await api.closeTodoistTask(taskId);
        if (snapshotTask?.isRecurring) {
          void get().syncTodoist();
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not complete task in Todoist.';
        set((s) => ({
          todoistTasks: snapshotTask && !s.todoistTasks.some((t) => t.id === taskId)
            ? [...s.todoistTasks, snapshotTask]
            : s.todoistTasks,
          bannerError: msg,
        }));
        const curDoc = get().doc;
        if (curDoc && originDate && curDoc.date === originDate && snapshotBlock) {
          const exists = curDoc.blocks.some((b) => b.source === 'todoist' && b.sourceId === taskId);
          const restoredBlocks = exists
            ? curDoc.blocks.map((b) =>
                b.source === 'todoist' && b.sourceId === taskId
                  ? { ...b, completed: snapshotBlock.completed }
                  : b,
              )
            : [...curDoc.blocks, snapshotBlock];
          commitDoc(set, { ...curDoc, blocks: restoredBlocks }, get().settings);
        }
      }
    },

    deleteTodoistTaskPermanently: async (taskId) => {
      if (!get().secretsStatus.hasTodoistToken) return;
      try {
        await api.deleteTodoistTask(taskId);
        // Always read fresh state after await to prevent stale-snapshot loss
        const curDoc = get().doc;
        const curSettings = get().settings;
        set((s) => ({
          todoistTasks: s.todoistTasks.filter((t) => t.id !== taskId),
          selectedId: s.selectedId === `td:${taskId}` ? null : s.selectedId,
        }));
        if (curDoc) {
          const nextDoc: DayDoc = {
            ...curDoc,
            blocks: curDoc.blocks.filter((b) => !(b.source === 'todoist' && b.sourceId === taskId)),
            hiddenTodoistIds: curDoc.hiddenTodoistIds.filter((id) => id !== taskId),
          };
          commitDoc(set, nextDoc, curSettings);
        }
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Could not delete task in Todoist.' });
      }
    },

    retryTaskSync: async (taskId) => {
      const payload = failedTodoistPayloads.get(taskId) ?? pendingTodoistPayloads.get(taskId);
      if (!payload) return;
      queueTodoistWrite(taskId, payload, true);
    },

    updateSettings: async (patch) => {
      const optimistic = { ...get().settings, ...patch };
      const curDoc = get().doc;
      set({
        settings: optimistic,
        colorMap: curDoc ? recolor(curDoc, optimistic) : {},
      });
      try {
        const saved = await api.saveSettings(patch);
        const latestDoc = get().doc;
        set({
          settings: saved,
          colorMap: latestDoc ? recolor(latestDoc, saved) : {},
        });
        if (patch.tvShows !== undefined) {
          void get().syncTvDay();
        }
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Failed to save settings.' });
      }
    },

    saveSecrets: async (patch) => {
      try {
        const secretsStatus = await api.saveSecrets(patch);
        set({ secretsStatus, bannerError: null });
        if (secretsStatus.hasTodoistToken) {
          void get().syncTodoist();
        } else {
          set({ todoistTasks: [], todoistProjects: [], todoistHasSynced: false });
        }
        if (patch.tmdbApiKey !== undefined && secretsStatus.hasTmdbKey) {
          void get().syncTvDay();
        }
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Failed to save credentials.' });
      }
    },

    disconnectGoogle: async () => {
      try {
        const secretsStatus = await api.disconnectGoogle();
        set({
          secretsStatus,
          calendars: [],
          birthdays: [],
          upcomingBirthdays: { today: [], nextWeek: [], thisMonth: [] },
          allDayEvents: [],
        });
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Failed to disconnect Google.' });
      }
    },

    saveSkeletonAndRollForward: async () => {
      const { doc, settings } = get();
      try {
        await api.saveSettings({ skeleton: settings.skeleton });
        const fromDate = doc?.date ?? todayISO();
        const res = await api.rollForwardSkeleton(fromDate);
        if (res.activeDay && get().doc?.date === res.activeDay.date) {
          commitDoc(set, res.activeDay, get().settings, false);
        }
      } catch (e) {
        set({ bannerError: e instanceof Error ? e.message : 'Failed to roll routines forward.' });
      }
    },

    setRange: (startHour, endHour) => {
      const { doc, settings } = get();
      if (!doc) return;
      if (!Number.isFinite(startHour) || !Number.isFinite(endHour)) return;
      const s = clamp(Math.trunc(startHour), 0, 23);
      const e = clamp(Math.trunc(endHour), s, 23);
      commitDoc(set, { ...doc, startHour: s, endHour: e }, settings);
    },

    setText: (patch) => {
      const { doc, settings } = get();
      if (!doc) return;
      commitDoc(set, { ...doc, ...patch }, settings);
    },

    recordPrint: (at = new Date()) => {
      const { doc, settings } = get();
      if (!doc) return;
      const printHistory = appendPrintRecord(doc, at);
      if (!printHistory) return; // identical reprint keeps its version
      commitDoc(set, { ...doc, printHistory }, settings);
    },

    replanFromWakeUp: (wakeMin, options) => {
      const { doc, settings, secretsStatus, todoistTasks } = get();
      if (!doc) return null;
      const previousSnapshot: DayDoc = {
        ...doc,
        blocks: doc.blocks.map((b) => ({ ...b })),
      };
      const previousTodoistTasks = todoistTasks.map((t) => ({ ...t }));
      const tomorrowISO = addDaysISO(doc.date, 1);

      const result = replanWakeUp(doc, wakeMin, {
        applyTriageCuts: true,
        overrides: options?.overrides,
        skipDaytimeMedia: options?.skipDaytimeMedia,
      });

      const deferredTodoistIds = new Set(
        result.deferredBlocks
          .filter((b) => b.source === 'todoist' && b.sourceId && !b.isRecurring)
          .map((b) => b.sourceId!),
      );
      const unscheduledTodoistIds = new Set(
        result.unscheduledBlocks
          .filter((b) => b.source === 'todoist' && b.sourceId)
          .map((b) => b.sourceId!),
      );
      const deferredManualBlocks = result.deferredBlocks.filter((b) => b.source !== 'todoist');
      const movedManualBlockIds = deferredManualBlocks.map((b) => b.id);

      lastWakeUpUndoMeta = {
        tomorrowDate: tomorrowISO,
        movedManualBlockIds,
        previousTodoistTasks,
      };

      const cutAt = new Date().toISOString();
      const newlyCut: ReplanCutBlock[] = [
        ...result.deferredBlocks.map((block) => ({ block, action: 'tomorrow' as const, cutAt })),
        ...result.unscheduledBlocks.map((block) => ({ block, action: 'unschedule' as const, cutAt })),
      ];
      const newlyCutIds = new Set(newlyCut.map((c) => c.block.id));
      const nextBlockIds = new Set(result.nextDoc.blocks.map((b) => b.id));
      const mergedCutBlocks: ReplanCutBlock[] = [
        ...newlyCut,
        ...(doc.replanCutBlocks ?? []).filter(
          (c) => !newlyCutIds.has(c.block.id) && !nextBlockIds.has(c.block.id),
        ),
      ];
      const nextDocWithCuts: DayDoc = {
        ...result.nextDoc,
        ...(mergedCutBlocks.length > 0 ? { replanCutBlocks: mergedCutBlocks } : { replanCutBlocks: undefined }),
      };

      set((s) => ({
        lastWakeUpSnapshot: previousSnapshot,
        todoistTasks: s.todoistTasks.map((task) => {
          if (deferredTodoistIds.has(task.id)) {
            return { ...task, dueDate: tomorrowISO, dueTimeMin: null, hasTime: false };
          }
          if (unscheduledTodoistIds.has(task.id)) {
            return { ...task, dueTimeMin: null, hasTime: false };
          }
          return task;
        }),
      }));
      commitDoc(set, nextDocWithCuts, settings);

      if (secretsStatus.hasTodoistToken) {
        const removedIds = new Set(
          result.changes
            .filter((c) => c.unscheduledToSidebar || c.deferredToTomorrow)
            .map((c) => c.blockId),
        );
        for (const change of result.changes) {
          if (change.source !== 'todoist' || !change.sourceId) continue;
          if (change.deferredToTomorrow) {
            queueTodoistWrite(
              change.sourceId,
              { action: 'defer', date: tomorrowISO, isRecurring: false },
              true,
            );
          } else if (change.unscheduledToSidebar) {
            queueTodoistWrite(change.sourceId, { action: 'unschedule' });
          }
        }
        const changedIds = new Set(
          result.changes.filter((c) => !removedIds.has(c.blockId)).map((c) => c.blockId),
        );
        for (const block of result.nextDoc.blocks) {
          if (changedIds.has(block.id) && block.source === 'todoist' && block.sourceId) {
            queueTodoistWrite(block.sourceId, {
              action: 'schedule',
              date: result.nextDoc.date,
              startMin: block.startMin,
              durationMin: block.endMin - block.startMin,
              isRecurring: block.isRecurring,
            });
          }
        }
      }

      // Move any deferred manual blocks cleanly onto Tomorrow's DayDoc
      if (deferredManualBlocks.length > 0) {
        void api
          .getDay(tomorrowISO)
          .then((tomorrowDoc) => {
            let nextTomorrow: DayDoc = {
              ...tomorrowDoc,
              blocks: [...tomorrowDoc.blocks],
            };
            const existingIds = new Set(nextTomorrow.blocks.map((b) => b.id));
            for (const mb of deferredManualBlocks) {
              if (existingIds.has(mb.id)) continue;
              const dur = Math.max(MIN_BLOCK, mb.endMin - mb.startMin);
              const startMin = findNextFreeSlot(nextTomorrow, dur);
              nextTomorrow = addBlock(nextTomorrow, {
                ...mb,
                startMin,
                endMin: Math.min((nextTomorrow.endHour + 1) * 60, startMin + dur),
              });
              existingIds.add(mb.id);
            }
            return api.saveDay(nextTomorrow);
          })
          .catch(() => {
            // Best-effort tomorrow persistence
          });
      }

      const deferredNames = result.deferredBlocks.map((b) => b.label);
      const unscheduledNames = result.unscheduledBlocks.map((b) => b.label);
      if (deferredNames.length > 0 || unscheduledNames.length > 0 || result.overflowed.length > 0) {
        const lang = settings.language === 'en' ? 'en' : 'cs';
        const parts: string[] = [];
        if (deferredNames.length > 0) {
          parts.push(
            lang === 'en'
              ? `Moved to tomorrow (${deferredNames.length}): ${deferredNames.join(', ')}`
              : `Přesunuto na zítra (${deferredNames.length}): ${deferredNames.join(', ')}`,
          );
        }
        if (unscheduledNames.length > 0) {
          parts.push(
            lang === 'en'
              ? `Unscheduled (${unscheduledNames.length}): ${unscheduledNames.join(', ')}`
              : `Odloženo ze dne (${unscheduledNames.length}): ${unscheduledNames.join(', ')}`,
          );
        }
        const msg =
          parts.length > 0
            ? `${lang === 'en' ? 'Wake-up replan:' : 'Přeplánování:'} ${parts.join(' · ')}`
            : MESSAGES[lang].wakeUpOverflowWarning(result.overflowed.map((c) => c.label).join(', '));
        set((s) => ({
          warnings: [
            ...s.warnings.filter(
              (w) => !w.startsWith('Přeplánování:') && !w.startsWith('Wake-up replan:'),
            ),
            msg,
          ],
        }));
      }

      return result;
    },

    lastWakeUpSnapshot: null,

    undoWakeUpReplan: () => {
      const { lastWakeUpSnapshot, doc, settings, secretsStatus } = get();
      if (!lastWakeUpSnapshot) return;
      const meta = lastWakeUpUndoMeta;
      lastWakeUpUndoMeta = null;

      commitDoc(set, lastWakeUpSnapshot, settings);
      set((s) => ({
        lastWakeUpSnapshot: null,
        ...(meta ? { todoistTasks: meta.previousTodoistTasks } : {}),
        warnings: s.warnings.filter(
          (w) => !w.startsWith('Přeplánování:') && !w.startsWith('Wake-up replan:'),
        ),
      }));

      if (secretsStatus.hasTodoistToken && doc) {
        for (const block of lastWakeUpSnapshot.blocks) {
          if (block.source === 'todoist' && block.sourceId) {
            queueTodoistWrite(block.sourceId, {
              action: 'schedule',
              date: lastWakeUpSnapshot.date,
              startMin: block.startMin,
              durationMin: block.endMin - block.startMin,
              isRecurring: block.isRecurring,
            });
          }
        }
      }

      if (meta && meta.movedManualBlockIds.length > 0) {
        const toRemove = new Set(meta.movedManualBlockIds);
        void api
          .getDay(meta.tomorrowDate)
          .then((tomorrowDoc) => {
            const filtered = tomorrowDoc.blocks.filter((b) => !toRemove.has(b.id));
            if (filtered.length !== tomorrowDoc.blocks.length) {
              return api.saveDay({ ...tomorrowDoc, blocks: filtered });
            }
          })
          .catch(() => {});
      }
    },

    restoreReplanCutBlock: (blockId, explicitStartMin) => {
      const { doc, settings, secretsStatus } = get();
      if (!doc) return;
      const cutItem = (doc.replanCutBlocks ?? []).find((c) => c.block.id === blockId);
      if (!cutItem) return;

      const dur = Math.max(MIN_BLOCK, cutItem.block.endMin - cutItem.block.startMin);
      const dayStart = doc.startHour * 60;
      const dayEnd = (doc.endHour + 1) * 60;
      const startMin =
        explicitStartMin !== undefined
          ? clamp(snapMinutes(explicitStartMin), dayStart, Math.max(dayStart, dayEnd - dur))
          : findNextFreeSlot(doc, dur);
      const restoredBlock: Block = {
        ...cutItem.block,
        startMin,
        endMin: Math.min(dayEnd, startMin + dur),
      };
      const remainingCuts = (doc.replanCutBlocks ?? []).filter((c) => c.block.id !== blockId);
      const nextDoc: DayDoc = {
        ...addBlock(doc, restoredBlock),
        replanCutBlocks: remainingCuts.length > 0 ? remainingCuts : undefined,
      };
      commitDoc(set, nextDoc, settings);

      if (restoredBlock.source === 'todoist' && restoredBlock.sourceId) {
        set((s) => ({
          todoistTasks: s.todoistTasks.map((task) =>
            task.id === restoredBlock.sourceId
              ? { ...task, dueDate: doc.date, dueTimeMin: startMin, hasTime: true }
              : task,
          ),
        }));
        if (secretsStatus.hasTodoistToken) {
          queueTodoistWrite(restoredBlock.sourceId, {
            action: 'schedule',
            date: doc.date,
            startMin,
            durationMin: restoredBlock.endMin - restoredBlock.startMin,
            isRecurring: restoredBlock.isRecurring,
          });
        }
      } else if (cutItem.action === 'tomorrow') {
        const tomorrowISO = addDaysISO(doc.date, 1);
        void api
          .getDay(tomorrowISO)
          .then((tomorrowDoc) => {
            const filtered = tomorrowDoc.blocks.filter((b) => b.id !== blockId);
            if (filtered.length !== tomorrowDoc.blocks.length) {
              return api.saveDay({ ...tomorrowDoc, blocks: filtered });
            }
          })
          .catch(() => {});
      }
    },

    dismissReplanCutBlock: (blockId) => {
      const { doc, settings } = get();
      if (!doc || !doc.replanCutBlocks?.length) return;
      const remaining = blockId
        ? doc.replanCutBlocks.filter((c) => c.block.id !== blockId)
        : [];
      const nextDoc: DayDoc = {
        ...doc,
        replanCutBlocks: remaining.length > 0 ? remaining : undefined,
      };
      commitDoc(set, nextDoc, settings);
    },
  };
});
