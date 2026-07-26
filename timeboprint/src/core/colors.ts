import type { Block } from './model';

const RECOLOR: ReadonlySet<Block['source']> = new Set(['manual', 'todoist', 'calendar']);

// The quarter grid WRAPS time into hour rows, so visual adjacency is not linear
// time adjacency: a block ending at 15:45 sits directly above a block starting at
// 16:00 in the same columns, so they touch across the row boundary even though
// their times aren't contiguous. Model each block as the (hour, quarter) cells it
// fills — quarter index q = minute/15, hour = q/4, quarter = q%4 — and treat two
// blocks as touching when any cells coincide (overlap) or share an edge (one
// stacked above the other, or abutting in the same hour row).
function cellsOf(b: Block): number[] {
  const first = Math.floor(b.startMin / 15);
  const last = Math.ceil(b.endMin / 15); // exclusive
  const out: number[] = [];
  for (let q = first; q < last; q++) out.push(q);
  return out;
}

function blocksTouch(a: Block, b: Block): boolean {
  const A = new Set(cellsOf(a));
  const sameRow = (p: number, q: number) => Math.floor(p / 4) === Math.floor(q / 4);
  for (const q of cellsOf(b)) {
    if (A.has(q)) return true;                     // overlapping cell
    if (A.has(q - 4) || A.has(q + 4)) return true; // stacked in the row above/below
    if (sameRow(q, q - 1) && A.has(q - 1)) return true; // abutting left in the same hour
    if (sameRow(q, q + 1) && A.has(q + 1)) return true; // abutting right in the same hour
  }
  return false;
}

/**
 * Pick a legible label color for a given block fill. Mirrors the paper sheet:
 * white on the dark saturated blocks (red/green/blue), near-black ink on the
 * light fills (yellow/peach/sage). Uses WCAG relative luminance.
 */
export function readableInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#241d12';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.45 ? '#241d12' : '#fffdf8';
}

/**
 * Returns a map of block.id -> color.
 * Fixed-source blocks (e.g. 'skeleton') keep their own color and act as constraints.
 * Recolorable blocks get the first palette color not used by any touching neighbor.
 */
export function assignColors(blocks: Block[], palette: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const b of blocks) result[b.id] = b.color; // default: keep existing

  const neighbors = (b: Block) => blocks.filter((o) => o.id !== b.id && blocksTouch(b, o));

  // Deterministic order so output is stable.
  const recolorable = blocks
    .filter((b) => RECOLOR.has(b.source))
    .sort((a, z) => a.startMin - z.startMin || a.colStart - z.colStart);

  const usage: Record<string, number> = Object.fromEntries(palette.map((c) => [c, 0]));

  for (const b of recolorable) {
    const taken = new Set(neighbors(b).map((n) => result[n.id]));
    const free = palette.filter((c) => !taken.has(c));
    // Seed the pick by the block id so each block gets a varied (effectively
    // random) colour instead of always palette[0] — while staying deterministic,
    // so the same sheet renders and prints identically every time.
    const chosen = free.length
      ? free[hashId(b.id) % free.length]
      // palette exhausted among neighbors: pick globally least-used color
      : [...palette].sort((x, y) => usage[x] - usage[y])[0];
    result[b.id] = chosen;
    usage[chosen] = (usage[chosen] ?? 0) + 1;
  }
  return result;
}

/** Small stable string hash (FNV-ish) for seeding deterministic colour choice. */
function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h = (h ^ id.charCodeAt(i)) >>> 0;
    h = (h * 16777619) >>> 0;
  }
  return h;
}
