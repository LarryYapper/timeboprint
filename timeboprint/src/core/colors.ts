import { CATEGORY } from '../../shared/defaults.ts';
import type { Block } from './model';

const RECOLOR: ReadonlySet<Block['source']> = new Set(['manual', 'todoist']);
const SEMANTIC_MANUAL_COLORS: ReadonlySet<string> = new Set(
  [CATEGORY.meal, CATEGORY.relax, CATEGORY.recharge].map((c) => c.toLowerCase()),
);

function cellKeys(b: Block): string[] {
  const first = Math.floor(b.startMin / 15);
  const last = Math.ceil(b.endMin / 15);
  const out: string[] = [];
  for (let q = first; q < last; q++) out.push(`${Math.floor(q / 4)}:${q % 4}`);
  return out;
}

function blocksTouch(a: Block, b: Block): boolean {
  const A = new Set(cellKeys(a));
  for (const key of cellKeys(b)) {
    const [h, c] = key.split(':').map(Number);
    for (let dh = -1; dh <= 1; dh++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (A.has(`${h + dh}:${c + dc}`)) return true;
      }
    }
  }
  return false;
}

/**
 * Pick a legible label color for a given block fill using WCAG relative luminance.
 */
export function readableInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#111111';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.30 ? '#111111' : '#ffffff';
}

/**
 * Returns a map of block.id -> color.
 * Fixed-source blocks ('skeleton', 'calendar') keep their own color; 'skeleton' acts
 * as a neighbor constraint while 'calendar' uses a distinct anchor surface.
 * Recolorable blocks ('manual', 'todoist') get a palette color not used by touching neighbors.
 */
export function assignColors(blocks: Block[], palette: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const b of blocks) result[b.id] = b.color;
  if (palette.length === 0) return result;

  const neighbors = (b: Block) =>
    blocks.filter((o) => o.id !== b.id && o.source !== 'calendar' && blocksTouch(b, o));

  const recolorable = blocks
    .filter(
      (b) =>
        RECOLOR.has(b.source)
        && !b.lockColor
        && !b.coverUrl
        && !(b.source === 'manual' && SEMANTIC_MANUAL_COLORS.has(b.color.toLowerCase())),
    )
    .sort((a, z) => a.startMin - z.startMin || a.id.localeCompare(z.id));

  const usage: Record<string, number> = Object.fromEntries(palette.map((c) => [c, 0]));

  for (const b of recolorable) {
    const taken = new Set(neighbors(b).map((n) => result[n.id]));
    const free = palette.filter((c) => !taken.has(c));
    const chosen = free.length
      ? free[hashId(b.id) % free.length]
      : [...palette].sort((x, y) => usage[x] - usage[y])[0];
    result[b.id] = chosen;
    usage[chosen] = (usage[chosen] ?? 0) + 1;
  }
  return result;
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h = (h ^ id.charCodeAt(i)) >>> 0;
    h = (h * 16777619) >>> 0;
  }
  return h;
}
