import { nanoid } from 'nanoid';
import { create } from 'zustand';
import {
  addBlock, createBlock, deleteBlock, moveBlock, newDay, resizeBlock, updateBlock,
  type Block, type DayDoc, type Settings,
} from '../core/model';
import { assignColors } from '../core/colors';
import { snapMinutes, clamp, COLS } from '../core/time';
import { hhmm, parseEntry } from '../core/blockEntry';
import { DEFAULT_SETTINGS } from '../constants';
import { listDays, loadDay, loadSettings, saveDay, saveSettings } from '../persistence/storage';
import { fetchAllTasks, fetchProjects, fetchUserId, closeTask, deleteTask, TodoistError } from '../integrations/todoist';
import { getAccessToken, fetchBirthdays, fetchTimedEvents } from '../integrations/googleCalendar';
import { mergeImport, selectImportableTasks, addDaysISO, type ImportHorizon } from '../core/todoistImport';

interface PlannerState {
  doc: DayDoc | null;
  settings: Settings;
  selectedId: string | null;
  colorMap: Record<string, string>;
  importing: boolean;
  importError: string | null;
  importHorizon: ImportHorizon;
  // Live ghost shown while a tray task is dragged over the grid (screen-only).
  dragPreview: { startMin: number; durMin: number } | null;
  // Prefill string for the open block-creator popup ("HHMM "), or null when closed.
  creatorPrefill: string | null;
  birthdays: string[];        // all-day birthday events for the open day (Google Calendar)
  googleConnected: boolean;   // a Calendar token has been granted this session
  detectedTodoistUserId: string | null; // last auto-detected Todoist user id (for Settings)
  loadBirthdays: () => Promise<void>;
  openDate: (date: string) => void;
  select: (id: string | null) => void;
  addManualBlock: (at: { startMin: number; colStart: number; durMin?: number }, label?: string) => void;
  // Block-creator popup: open (optionally prefilled with a clicked time), commit
  // the typed "time · label · minutes" entry, or cancel without creating.
  openCreator: (defaultStartMin?: number) => void;
  commitCreator: (entry: string) => void;
  cancelCreator: () => void;
  setDragPreview: (p: { startMin: number; durMin: number } | null) => void;
  move: (id: string, to: { startMin: number; colStart: number }) => void;
  resize: (id: string, edges: Parameters<typeof resizeBlock>[2]) => void;
  edit: (id: string, patch: Partial<Block>) => void;
  remove: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  saveSkeleton: () => void;
  setRange: (startHour: number, endHour: number) => void;
  setText: (patch: { title?: string; quote?: string }) => void;
  runImport: (date: string) => Promise<void>;
  refreshImport: () => void;
  setImportHorizon: (horizon: ImportHorizon) => void;
  scheduleFromTray: (id: string, to: { startMin: number; colStart: number }) => void;
  discardFromTray: (id: string) => void;
  completeTask: (id: string) => Promise<void>;
  deleteFromTodoist: (id: string) => Promise<void>;
  dismissImportError: () => void;
}

function recolor(doc: DayDoc, settings: Settings): Record<string, string> {
  return assignColors(doc.blocks, settings.taskPalette);
}

function commit(set: (s: Partial<PlannerState>) => void, doc: DayDoc, settings: Settings) {
  saveDay(doc);
  set({ doc, colorMap: recolor(doc, settings) });
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const usePlanner = create<PlannerState>((set, get) => ({
  doc: null,
  // Merge over defaults so settings saved before a new field existed still pick up its default.
  settings: { ...DEFAULT_SETTINGS, ...(loadSettings() ?? {}) },
  selectedId: null,
  colorMap: {},
  importing: false,
  importError: null,
  importHorizon: 'today',
  dragPreview: null,
  creatorPrefill: null,
  birthdays: [],
  googleConnected: false,
  detectedTodoistUserId: null,

  setDragPreview: (p) => set({ dragPreview: p }),

  // Read the open day from Google Calendar: all-day events from the birthday
  // calendar go to the header; timed events from the primary calendar land on the
  // grid as 'calendar' blocks (deduped by event id). First call opens Google's
  // consent popup, so it must be triggered from a user gesture.
  loadBirthdays: async () => {
    const { doc, settings } = get();
    if (!doc || !settings.googleClientId) return;
    try {
      const token = await getAccessToken(settings.googleClientId);
      const [names, events] = await Promise.all([
        fetchBirthdays(token, settings.birthdayCalendar ?? '', doc.date),
        fetchTimedEvents(token, doc.date),
      ]);
      const cur = get().doc;
      if (!cur || cur.date !== doc.date) { set({ birthdays: names, googleConnected: true }); return; }
      const existing = new Set(cur.blocks.map((b) => b.sourceId).filter(Boolean));
      const rangeStart = cur.startHour * 60;
      const rangeEnd = (cur.endHour + 1) * 60;
      const fresh = events
        .filter((e) => !existing.has(e.id) && e.startMin >= rangeStart && e.startMin < rangeEnd)
        .map((e) => createBlock({
          label: e.summary, startMin: snapMinutes(e.startMin), endMin: snapMinutes(e.endMin),
          colStart: 0, colSpan: 2, color: settings.taskPalette[0], source: 'calendar', sourceId: e.id,
        }));
      if (fresh.length) commit(set, { ...cur, blocks: [...cur.blocks, ...fresh] }, settings);
      set({ birthdays: names, googleConnected: true });
    } catch (e) {
      set({ importError: e instanceof Error ? e.message : 'Google Calendar failed.' });
    }
  },

  openDate: (date) => {
    const settings = get().settings;
    const doc = loadDay(date) ?? newDay(date, settings);
    saveDay(doc);
    set({ doc, selectedId: null, colorMap: recolor(doc, settings), importError: null, importing: false, birthdays: [], creatorPrefill: null });
    if (settings.todoistToken && !doc.todoistImportedAt) {
      void get().runImport(date);
    }
    if (get().googleConnected) void get().loadBirthdays(); // token cached → silent refresh
  },

  select: (id) => set({ selectedId: id }),

  addManualBlock: (at, label = 'New') => {
    const { doc, settings } = get();
    if (!doc) return;
    const block = createBlock({
      label, startMin: at.startMin, endMin: at.startMin + (at.durMin ?? 15),
      colStart: at.colStart, colSpan: 2, color: settings.taskPalette[0], source: 'manual',
    });
    commit(set, addBlock(doc, block), settings);
    // Don't auto-select the new block: a selected block shows its delete cross,
    // which is confusing right after creating one. Drag/resize still work on click.
    set({ selectedId: null });
  },

  // Open the creator popup prefilled with `defaultStartMin` (e.g. a clicked cell's
  // time), otherwise the start of the printed day. The prefill is bare "HHMM " so
  // the popup can drop the cursor after it and typing appends the label.
  openCreator: (defaultStartMin) => {
    const { doc } = get();
    if (!doc) return;
    const dayStart = doc.startHour * 60;
    const dayEnd = (doc.endHour + 1) * 60;
    const prefill = clamp(snapMinutes(defaultStartMin ?? dayStart), dayStart, dayEnd - 15);
    set({ creatorPrefill: `${hhmm(prefill)} ` });
  },

  // Parse the submitted "time · label · minutes" entry and add the block, snapped
  // to the 15-min grid and kept inside the printed day. Always closes the popup;
  // an unparseable time creates nothing rather than guessing.
  commitCreator: (entry) => {
    const { doc } = get();
    set({ creatorPrefill: null });
    if (!doc) return;
    const parsed = parseEntry(entry);
    if (parsed == null) return;
    const dayStart = doc.startHour * 60;
    const dayEnd = (doc.endHour + 1) * 60;
    const startMin = clamp(snapMinutes(parsed.startMin), dayStart, dayEnd - 15);
    const durMin = clamp(snapMinutes(parsed.durMin), 15, dayEnd - startMin);
    get().addManualBlock({ startMin, colStart: 0, durMin }, parsed.label);
  },

  cancelCreator: () => set({ creatorPrefill: null }),

  move: (id, to) => {
    const { doc, settings } = get();
    if (doc) commit(set, moveBlock(doc, id, to), settings);
  },

  resize: (id, edges) => {
    const { doc, settings } = get();
    if (doc) commit(set, resizeBlock(doc, id, edges), settings);
  },

  edit: (id, patch) => {
    const { doc, settings } = get();
    if (doc) commit(set, updateBlock(doc, id, patch), settings);
  },

  remove: (id) => {
    const { doc, settings } = get();
    if (doc) commit(set, deleteBlock(doc, id), settings);
    set({ selectedId: null });
  },

  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    saveSettings(settings);
    const doc = get().doc;
    set({ settings, colorMap: doc ? recolor(doc, settings) : {} });
  },

  // Save the daily-routine template (already persisted to settings.skeleton on edit)
  // and roll it forward: rewrite the skeleton blocks of every stored day on or after
  // today, leaving manual/todoist/calendar blocks untouched. Past days keep their old
  // routines; future days not yet created inherit the template via newDay.
  saveSkeleton: () => {
    const { settings, doc } = get();
    const today = todayISO();
    for (const date of listDays()) {
      if (date < today) continue; // only from today upwards (YYYY-MM-DD compares lexically)
      const day = loadDay(date);
      if (!day) continue;
      const kept = day.blocks.filter((b) => b.source !== 'skeleton');
      const fresh = settings.skeleton.map((b) => ({ ...b, id: nanoid() }));
      saveDay({ ...day, blocks: [...fresh, ...kept] });
    }
    if (doc && doc.date >= today) {
      const reloaded = loadDay(doc.date);
      if (reloaded) set({ doc: reloaded, colorMap: recolor(reloaded, settings) });
    }
  },

  setRange: (startHour, endHour) => {
    const { doc, settings } = get();
    if (doc) commit(set, { ...doc, startHour, endHour }, settings);
  },

  setText: (patch) => {
    const { doc, settings } = get();
    if (doc) commit(set, { ...doc, ...patch }, settings);
  },

  runImport: async (date) => {
    const { settings } = get();
    if (!settings.todoistToken) return;
    set({ importing: true, importError: null });
    try {
      const [allTasks, projects, fetchedUid] = await Promise.all([
        fetchAllTasks(settings.todoistToken),
        fetchProjects(settings.todoistToken),
        fetchUserId(settings.todoistToken),
      ]);
      const current = get().doc;
      if (!current || current.date !== date) {
        set({ importing: false });
        return; // user navigated away; drop the result
      }
      // Prefer a manually-set id (reliable); fall back to auto-detection.
      set({ detectedTodoistUserId: fetchedUid ?? null }); // surface it in Settings
      const myUserId = settings.todoistUserId?.trim() || fetchedUid || undefined;
      const tasks = selectImportableTasks(
        allTasks, projects, settings.excludedTodoistProjects ?? [],
        settings.assignedOnlyProjects ?? [], myUserId,
      );
      // Purge tasks already on the sheet that are now excluded (e.g. Zvykovník
      // imported before exclusion worked): fetched, but no longer importable.
      const importableIds = new Set(tasks.map((t) => t.id));
      const fetchedIds = new Set(allTasks.map((t) => t.id));
      const isExcluded = (b: Block) =>
        b.source === 'todoist' && !!b.sourceId && fetchedIds.has(b.sourceId) && !importableIds.has(b.sourceId);
      const pruned: DayDoc = {
        ...current,
        blocks: current.blocks.filter((b) => !isExcluded(b)),
        unscheduled: (current.unscheduled ?? []).filter((b) => !isExcluded(b)),
      };
      const merged = { ...mergeImport(pruned, tasks, todayISO(), get().importHorizon), todoistImportedAt: new Date().toISOString() };
      saveDay(merged);
      set({ doc: merged, colorMap: recolor(merged, get().settings), importing: false });
    } catch (e) {
      set({
        importing: false,
        importError: e instanceof TodoistError ? e.message : 'Todoist import failed.',
      });
    }
  },

  // Manual re-fetch for the open day, bypassing the once-per-day guard in openDate.
  // mergeImport dedups by sourceId, so existing tasks are not duplicated; new (or
  // previously-cleared) tasks are pulled in.
  refreshImport: () => {
    const doc = get().doc;
    if (doc) void get().runImport(doc.date);
  },

  // Set the planning horizon and jump the open sheet to the matching day
  // (Today → real today, Tomorrow → today + 1). openDate auto-imports an unstamped
  // day; for an already-imported one we force a re-import so the current filters
  // (e.g. assigned-to-me in shared projects) re-apply to this horizon and any tasks
  // now assigned to others get purged.
  setImportHorizon: (horizon) => {
    set({ importHorizon: horizon });
    const base = todayISO();
    const date = horizon === 'tomorrow' ? addDaysISO(base, 1) : base;
    get().openDate(date);
    const doc = get().doc;
    if (get().settings.todoistToken && doc?.todoistImportedAt) void get().runImport(date);
  },

  dismissImportError: () => set({ importError: null }),

  scheduleFromTray: (id, to) => {
    const { doc, settings } = get();
    if (!doc?.unscheduled) return;
    const block = doc.unscheduled.find((b) => b.id === id);
    if (!block) return;
    const startMin = snapMinutes(to.startMin);
    const dur = block.endMin - block.startMin;
    const placed: Block = {
      ...block,
      startMin,
      endMin: startMin + dur,
      colStart: clamp(to.colStart, 0, COLS - block.colSpan),
    };
    const next: DayDoc = {
      ...doc,
      blocks: [...doc.blocks, placed],
      unscheduled: doc.unscheduled.filter((b) => b.id !== id),
    };
    commit(set, next, settings);
    set({ selectedId: placed.id });
  },

  discardFromTray: (id) => {
    const { doc, settings } = get();
    if (!doc?.unscheduled) return;
    const next: DayDoc = { ...doc, unscheduled: doc.unscheduled.filter((b) => b.id !== id) };
    commit(set, next, settings);
  },

  // Mark a task complete. Drop it from the grid/tray immediately for instant
  // feedback, then close it in Todoist in the background (todoist blocks with a
  // token). On failure, restore the block and surface the error.
  completeTask: async (id) => {
    const { doc, settings } = get();
    if (!doc) return;
    const inTray = !!doc.unscheduled?.find((b) => b.id === id);
    const block = doc.unscheduled?.find((b) => b.id === id) ?? doc.blocks.find((b) => b.id === id);
    if (!block) return;
    commit(set, {
      ...doc,
      blocks: doc.blocks.filter((b) => b.id !== id),
      unscheduled: (doc.unscheduled ?? []).filter((b) => b.id !== id),
    }, settings);
    set({ selectedId: null });
    if (block.source !== 'todoist' || !block.sourceId || !settings.todoistToken) return;
    try {
      await closeTask(settings.todoistToken, block.sourceId);
    } catch (e) {
      const cur = get().doc;
      if (cur) {
        commit(set, inTray
          ? { ...cur, unscheduled: [...(cur.unscheduled ?? []), block] }
          : { ...cur, blocks: [...cur.blocks, block] }, settings);
      }
      set({ importError: e instanceof TodoistError ? e.message : 'Todoist complete failed.' });
    }
  },

  // Permanently delete the task's Todoist source, then drop it from the grid or tray.
  // No-op for non-todoist blocks or when no token is set; errors surface in the bar.
  deleteFromTodoist: async (id) => {
    const { doc, settings } = get();
    if (!doc) return;
    const block = doc.unscheduled?.find((b) => b.id === id) ?? doc.blocks.find((b) => b.id === id);
    if (!block?.sourceId || block.source !== 'todoist' || !settings.todoistToken) return;
    try {
      await deleteTask(settings.todoistToken, block.sourceId);
      const next: DayDoc = {
        ...doc,
        blocks: doc.blocks.filter((b) => b.id !== id),
        unscheduled: (doc.unscheduled ?? []).filter((b) => b.id !== id),
      };
      commit(set, next, settings);
      set({ selectedId: null });
    } catch (e) {
      set({ importError: e instanceof TodoistError ? e.message : 'Todoist delete failed.' });
    }
  },
}));
