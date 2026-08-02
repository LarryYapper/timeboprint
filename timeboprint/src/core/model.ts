import { nanoid } from 'nanoid';
import { snapMinutes, clamp, COLS } from './time';

export type BlockSource = 'skeleton' | 'todoist' | 'calendar' | 'manual';

export interface Block {
  id: string;
  label: string;
  startMin: number;
  endMin: number;
  colStart: number; // 0..3
  colSpan: number;  // 1..4
  color: string;
  source: BlockSource;
  sourceId?: string;
  locked?: boolean;
}

export interface DayDoc {
  date: string; // YYYY-MM-DD
  startHour: number;
  endHour: number;
  title: string;
  quote: string;
  blocks: Block[];
  unscheduled?: Block[];      // screen-only tray (imported, not yet placed)
  todoistImportedAt?: string; // ISO timestamp; set once import succeeds for the day
}

export interface Settings {
  skeleton: Block[];
  categories: { name: string; color: string }[];
  taskPalette: string[];
  deselectedCalendars: string[];
  todoistToken?: string;
  todoistUserId?: string; // my Todoist user id (manual override for the assigned-to-me filter)
  excludedTodoistProjects?: string[];
  assignedOnlyProjects?: string[]; // shared projects where only tasks assigned to me import
  googleClientId?: string;
  birthdayCalendar?: string; // Google Calendar name to read all-day birthday events from
  igorHost?: string;         // hostname of the IGOR desk timer on the LAN (default igor.local)
}

export const DEFAULT_TITLE = 'Timeboxing';
export const DEFAULT_QUOTE =
  '„What I do everyday matters more than what I do once in a while." – Gretchen Rubin';

export function createBlock(p: Omit<Block, 'id'> & { id?: string }): Block {
  return { id: p.id ?? nanoid(), ...p };
}

export function newDay(date: string, settings: Settings, startHour = 6, endHour = 23): DayDoc {
  return {
    date,
    startHour,
    endHour,
    title: DEFAULT_TITLE,
    quote: DEFAULT_QUOTE,
    blocks: settings.skeleton.map((b) => ({ ...b, id: nanoid() })),
    unscheduled: [],
  };
}

export function addBlock(doc: DayDoc, block: Block): DayDoc {
  return { ...doc, blocks: [...doc.blocks, block] };
}

export function updateBlock(doc: DayDoc, id: string, patch: Partial<Block>): DayDoc {
  return { ...doc, blocks: doc.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) };
}

export function deleteBlock(doc: DayDoc, id: string): DayDoc {
  return { ...doc, blocks: doc.blocks.filter((b) => b.id !== id) };
}

function fitColStart(colStart: number, colSpan: number): number {
  return clamp(colStart, 0, COLS - colSpan);
}

// internal helper to map a single block
function mapBlock(doc: DayDoc, id: string, fn: (b: Block) => Block): DayDoc {
  return { ...doc, blocks: doc.blocks.map((b) => (b.id === id ? fn(b) : b)) };
}

export function moveBlock(doc: DayDoc, id: string, to: { startMin: number; colStart: number }): DayDoc {
  return mapBlock(doc, id, (b) => {
    const dur = b.endMin - b.startMin;
    const startMin = snapMinutes(to.startMin);
    return { ...b, startMin, endMin: startMin + dur, colStart: fitColStart(to.colStart, b.colSpan) };
  });
}

export function resizeBlock(
  doc: DayDoc,
  id: string,
  edges: { startMin?: number; endMin?: number; colStart?: number; colSpan?: number },
): DayDoc {
  return mapBlock(doc, id, (b) => {
    let startMin = edges.startMin != null ? snapMinutes(edges.startMin) : b.startMin;
    let endMin = edges.endMin != null ? snapMinutes(edges.endMin) : b.endMin;
    if (endMin - startMin < 15) {
      if (edges.endMin != null) endMin = startMin + 15;
      else startMin = endMin - 15;
    }
    const colSpan = edges.colSpan != null ? clamp(edges.colSpan, 1, COLS) : b.colSpan;
    const colStart = fitColStart(edges.colStart != null ? edges.colStart : b.colStart, colSpan);
    return { ...b, startMin, endMin, colStart, colSpan };
  });
}
