import { create } from 'zustand';
import {
  addBlock, createBlock, deleteBlock, moveBlock, newDay, resizeBlock, updateBlock,
  type Block, type DayDoc, type Settings,
} from '../core/model';
import { assignColors } from '../core/colors';
import { snapMinutes, clamp, COLS } from '../core/time';
import { DEFAULT_SETTINGS } from '../constants';
import { loadDay, loadSettings, saveDay, saveSettings } from '../persistence/storage';
import { fetchAllTasks, fetchProjects, deleteTask, TodoistError } from '../integrations/todoist';
import { mergeImport, selectImportableTasks, addDaysISO, type ImportHorizon } from '../core/todoistImport';

interface PlannerState {
  doc: DayDoc | null;
  settings: Settings;
  selectedId: string | null;
  colorMap: Record<string, string>;
  importing: boolean;
  importError: string | null;
  importHorizon: ImportHorizon;
  openDate: (date: string) => void;
  select: (id: string | null) => void;
  addManualBlock: (at: { startMin: number; colStart: number }) => void;
  move: (id: string, to: { startMin: number; colStart: number }) => void;
  resize: (id: string, edges: Parameters<typeof resizeBlock>[2]) => void;
  edit: (id: string, patch: Partial<Block>) => void;
  remove: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  setRange: (startHour: number, endHour: number) => void;
  setText: (patch: { title?: string; quote?: string }) => void;
  runImport: (date: string) => Promise<void>;
  refreshImport: () => void;
  setImportHorizon: (horizon: ImportHorizon) => void;
  scheduleFromTray: (id: string, to: { startMin: number; colStart: number }) => void;
  discardFromTray: (id: string) => void;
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

  openDate: (date) => {
    const settings = get().settings;
    const doc = loadDay(date) ?? newDay(date, settings);
    saveDay(doc);
    set({ doc, selectedId: null, colorMap: recolor(doc, settings), importError: null, importing: false });
    if (settings.todoistToken && !doc.todoistImportedAt) {
      void get().runImport(date);
    }
  },

  select: (id) => set({ selectedId: id }),

  addManualBlock: (at) => {
    const { doc, settings } = get();
    if (!doc) return;
    const block = createBlock({
      label: 'New', startMin: at.startMin, endMin: at.startMin + 30,
      colStart: at.colStart, colSpan: 2, color: settings.taskPalette[0], source: 'manual',
    });
    commit(set, addBlock(doc, block), settings);
    set({ selectedId: block.id });
  },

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
      const [allTasks, projects] = await Promise.all([
        fetchAllTasks(settings.todoistToken),
        fetchProjects(settings.todoistToken),
      ]);
      const current = get().doc;
      if (!current || current.date !== date) {
        set({ importing: false });
        return; // user navigated away; drop the result
      }
      const tasks = selectImportableTasks(allTasks, projects, settings.excludedTodoistProjects ?? []);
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
  // (Today → real today, Tomorrow → today + 1). Import itself stays on the
  // explicit refresh button; openDate may auto-import once for an unstamped day.
  setImportHorizon: (horizon) => {
    set({ importHorizon: horizon });
    const base = todayISO();
    get().openDate(horizon === 'tomorrow' ? addDaysISO(base, 1) : base);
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

  // Permanently delete the tray task's Todoist source, then drop it from the tray.
  // No-op for non-todoist chips or when no token is set; errors surface in the bar.
  deleteFromTodoist: async (id) => {
    const { doc, settings } = get();
    const block = doc?.unscheduled?.find((b) => b.id === id);
    if (!doc?.unscheduled || !block?.sourceId || block.source !== 'todoist' || !settings.todoistToken) return;
    try {
      await deleteTask(settings.todoistToken, block.sourceId);
      const next: DayDoc = { ...doc, unscheduled: doc.unscheduled.filter((b) => b.id !== id) };
      commit(set, next, settings);
    } catch (e) {
      set({ importError: e instanceof TodoistError ? e.message : 'Todoist delete failed.' });
    }
  },
}));
