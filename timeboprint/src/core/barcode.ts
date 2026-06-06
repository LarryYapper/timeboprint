import type { Block } from './model';

// Barcode geometry. A ~16-char Todoist id at X=0.25mm is ~58mm wide and needs
// ~9mm of height for reliable handheld-laser reads (ISO 15416). That does not
// fit cleanly on a timebox block, so barcodes are rendered full-size in a legend
// on the same printed page, each keyed to a #n tag on its block.
export const X_DIM_MM = 0.25;     // narrowest bar width (laser-reliable)
export const QUIET_MODULES = 10;  // quiet zone each side, in modules
export const LEGEND_BAR_MM = 9;   // barcode height in the legend

export interface TaskRef { id: string; n: number; }

/**
 * Number every Todoist block that carries a sourceId, ordered by start time
 * (colStart as tiebreaker), for display in the barcode legend.
 * Non-todoist blocks and todoist blocks without a sourceId are ignored.
 */
export function numberTodoistTasks(blocks: Block[]): TaskRef[] {
  return blocks
    .filter((b) => b.source === 'todoist' && !!b.sourceId)
    .sort((a, z) => a.startMin - z.startMin || a.colStart - z.colStart)
    .map((b, i) => ({ id: b.id, n: i + 1 }));
}
