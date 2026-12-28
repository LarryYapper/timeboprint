import type { Block } from './model';

export const X_DIM_MM = 0.25;     // narrowest bar width (laser-reliable)
export const QUIET_MODULES = 10;  // quiet zone each side, in modules
export const LEGEND_BAR_MM = 7;   // barcode height in the legend

export interface TaskRef { id: string; n: number; }

/**
 * Number every Todoist block that carries a sourceId, ordered by start time
 * (id as deterministic tiebreaker), for display in the Code 128 barcode legend.
 */
export function numberTodoistTasks(blocks: Block[]): TaskRef[] {
  return blocks
    .filter((b) => b.source === 'todoist' && !!b.sourceId)
    .sort((a, z) => a.startMin - z.startMin || a.id.localeCompare(z.id))
    .map((b, i) => ({ id: b.id, n: i + 1 }));
}
