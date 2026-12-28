import { nanoid } from 'nanoid';
import { clamp, MIN_BLOCK, snapMinutes } from './time';
import type { Block, BlockSource, DayDoc, Settings } from '../../shared/types.ts';

export type { Block, BlockSource, DayDoc, Settings };

export function createBlock(p: Omit<Block, 'id'> & { id?: string }): Block {
  return { id: p.id ?? nanoid(), ...p };
}

export function newDay(date: string, settings: Settings, startHour = settings.defaultStartHour, endHour = settings.defaultEndHour): DayDoc {
  return {
    date,
    startHour,
    endHour,
    title: settings.defaultTitle,
    quote: settings.defaultQuote,
    blocks: settings.skeleton.map((b) => ({ ...b, id: nanoid(), source: 'skeleton' })),
    hiddenTodoistIds: [],
    hiddenCalendarEventIds: [],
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

function mapBlock(doc: DayDoc, id: string, fn: (b: Block) => Block): DayDoc {
  return { ...doc, blocks: doc.blocks.map((b) => (b.id === id ? fn(b) : b)) };
}

export function moveBlock(
  doc: DayDoc,
  id: string,
  to: { startMin: number },
  bounds?: { minStart?: number; maxEnd?: number },
): DayDoc {
  return mapBlock(doc, id, (b) => {
    const dur = Math.max(MIN_BLOCK, b.endMin - b.startMin);
    const minStart = bounds?.minStart ?? 0;
    const maxEnd = bounds?.maxEnd ?? 1440;
    const maxStart = Math.max(minStart, maxEnd - dur);
    const startMin = clamp(snapMinutes(to.startMin), minStart, maxStart);
    return { ...b, startMin, endMin: startMin + dur };
  });
}

export function resizeBlock(
  doc: DayDoc,
  id: string,
  edges: { startMin?: number; endMin?: number },
  bounds?: { minStart?: number; maxEnd?: number },
): DayDoc {
  return mapBlock(doc, id, (b) => {
    const minStart = bounds?.minStart ?? 0;
    const maxEnd = bounds?.maxEnd ?? 1440;
    let startMin = edges.startMin != null ? clamp(snapMinutes(edges.startMin), minStart, maxEnd - MIN_BLOCK) : b.startMin;
    let endMin = edges.endMin != null ? clamp(snapMinutes(edges.endMin), minStart + MIN_BLOCK, maxEnd) : b.endMin;
    if (endMin - startMin < MIN_BLOCK) {
      if (edges.endMin != null) {
        endMin = Math.min(maxEnd, startMin + MIN_BLOCK);
        if (endMin - startMin < MIN_BLOCK) startMin = endMin - MIN_BLOCK;
      } else {
        startMin = Math.max(minStart, endMin - MIN_BLOCK);
        if (endMin - startMin < MIN_BLOCK) endMin = startMin + MIN_BLOCK;
      }
    }
    return { ...b, startMin, endMin };
  });
}
