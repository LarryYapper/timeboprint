export interface ExtractedBookPalette {
  dominantColor: string;
  palette: string[];
}

export const FALLBACK_BOOK_PALETTE = ['#588985', '#3077b5', '#d23830', '#eca621'];

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

function isNearWhiteHsl(s: number, l: number): boolean {
  return l >= 0.80 || (l >= 0.72 && s < 0.25);
}

/**
 * Returns true when a hex color is white, off-white, ivory, or washed-out light grey.
 */
export function isNearWhiteColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const { s, l } = rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
  return isNearWhiteHsl(s, l);
}

function rgbDist(a: [number, number, number], b: [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Extract up to `count` distinct cover swatches from RGBA pixels,
 * weighting vibrant readable colors above white/black/grey backgrounds.
 */
export function extractPaletteFromPixels(
  rgba: Uint8ClampedArray,
  count = 4,
): ExtractedBookPalette {
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();

  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 140) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cur = buckets.get(key);
    if (cur) {
      cur.r += r;
      cur.g += g;
      cur.b += b;
      cur.n += 1;
    } else {
      buckets.set(key, { r, g, b, n: 1 });
    }
  }

  if (buckets.size === 0) {
    return { dominantColor: FALLBACK_BOOK_PALETTE[0], palette: [...FALLBACK_BOOK_PALETTE] };
  }

  interface ScoredCluster {
    rgb: [number, number, number];
    hex: string;
    score: number;
    n: number;
  }

  const clusters: ScoredCluster[] = [];
  for (const b of buckets.values()) {
    const r = b.r / b.n;
    const g = b.g / b.n;
    const bl = b.b / b.n;
    const { s, l } = rgbToHsl(r, g, bl);
    if (isNearWhiteHsl(s, l)) continue;

    // Weight frequency with strong preference for vibrant, readable mid-tones
    let weight: number;
    if (l < 0.1) {
      weight = 0.08;
    } else if (s < 0.14) {
      weight = 0.22;
    } else {
      const lightnessFactor = 1 - Math.abs(l - 0.46) * 0.9;
      weight = (0.5 + s * 2.6) * Math.max(0.35, lightnessFactor);
    }

    clusters.push({
      rgb: [r, g, bl],
      hex: rgbToHex(r, g, bl),
      score: Math.pow(b.n, 0.72) * weight,
      n: b.n,
    });
  }

  clusters.sort((a, b) => b.score - a.score);

  const picked: ScoredCluster[] = [];
  for (const minDistance of [56, 32, 16, 0]) {
    for (const c of clusters) {
      if (picked.length >= count) break;
      if (picked.some((p) => rgbDist(p.rgb, c.rgb) < minDistance)) continue;
      if (picked.some((p) => p.hex === c.hex)) continue;
      picked.push(c);
    }
    if (picked.length >= count) break;
  }

  const palette = picked.map((p) => p.hex);
  if (palette.length === 0) {
    return { dominantColor: FALLBACK_BOOK_PALETTE[0], palette: [...FALLBACK_BOOK_PALETTE] };
  }
  return {
    dominantColor: palette[0],
    palette,
  };
}

/**
 * Load an image URL (same-origin proxy, cached cover, or data URL) into an
 * offscreen canvas and extract its vibrant-first dominant color + 4-swatch palette.
 */
export function extractPaletteFromImageUrl(url: string): Promise<ExtractedBookPalette> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: ExtractedBookPalette) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };
    const fallback = { dominantColor: FALLBACK_BOOK_PALETTE[0], palette: [...FALLBACK_BOOK_PALETTE] };
    const timer = setTimeout(() => finish(fallback), 3000);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = 48;
        const h = 72;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        finish(extractPaletteFromPixels(data, 4));
      } catch {
        finish(fallback);
      }
    };
    img.onerror = () => {
      finish(fallback);
    };
    img.src = url;
  });
}
