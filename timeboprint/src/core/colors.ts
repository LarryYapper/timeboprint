import type { Block } from './model';
import { rectsTouch } from './time';

const RECOLOR: ReadonlySet<Block['source']> = new Set(['manual', 'todoist', 'calendar']);

/**
 * Returns a map of block.id -> color.
 * Fixed-source blocks (e.g. 'skeleton') keep their own color and act as constraints.
 * Recolorable blocks get the first palette color not used by any touching neighbor.
 */
export function assignColors(blocks: Block[], palette: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const b of blocks) result[b.id] = b.color; // default: keep existing

  const neighbors = (b: Block) => blocks.filter((o) => o.id !== b.id && rectsTouch(b, o));

  // Deterministic order so output is stable.
  const recolorable = blocks
    .filter((b) => RECOLOR.has(b.source))
    .sort((a, z) => a.startMin - z.startMin || a.colStart - z.colStart);

  const usage: Record<string, number> = Object.fromEntries(palette.map((c) => [c, 0]));

  for (const b of recolorable) {
    const taken = new Set(neighbors(b).map((n) => result[n.id]));
    let chosen = palette.find((c) => !taken.has(c));
    if (!chosen) {
      // palette exhausted among neighbors: pick globally least-used color
      chosen = [...palette].sort((x, y) => usage[x] - usage[y])[0];
    }
    result[b.id] = chosen;
    usage[chosen] = (usage[chosen] ?? 0) + 1;
  }
  return result;
}
