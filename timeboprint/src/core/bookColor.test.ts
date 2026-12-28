import { describe, expect, it } from 'vitest';
import {
  extractPaletteFromPixels,
  FALLBACK_BOOK_PALETTE,
  isNearWhiteColor,
} from './bookColor';

describe('extractPaletteFromPixels', () => {
  it('picks vibrant cover accent over a predominantly white background and returns distinct swatches', () => {
    // 70 white pixels + 20 vivid coral-red pixels (#d23830) + 10 vivid teal pixels (#0d939f)
    const total = 100;
    const rgba = new Uint8ClampedArray(total * 4);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      if (i < 70) {
        rgba[idx] = 250;
        rgba[idx + 1] = 250;
        rgba[idx + 2] = 250;
      } else if (i < 90) {
        rgba[idx] = 210;
        rgba[idx + 1] = 56;
        rgba[idx + 2] = 48;
      } else {
        rgba[idx] = 13;
        rgba[idx + 1] = 147;
        rgba[idx + 2] = 159;
      }
      rgba[idx + 3] = 255;
    }

    const res = extractPaletteFromPixels(rgba, 4);
    expect(res.dominantColor).toBe('#d23830');
    expect(res.palette).toContain('#d23830');
    expect(res.palette).toContain('#0d939f');
    expect(res.palette.length).toBeGreaterThanOrEqual(2);
    expect(res.palette.every((hex) => !isNearWhiteColor(hex))).toBe(true);
  });

  it('never picks off-white / light grey as dominant color and falls back on pure white images', () => {
    // 95 off-white pixels (#f4f2ec) + 5 dark charcoal pixels (#2d3436) -> picks dark charcoal, not white
    const total = 100;
    const rgba = new Uint8ClampedArray(total * 4);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      if (i < 95) {
        rgba[idx] = 244;
        rgba[idx + 1] = 242;
        rgba[idx + 2] = 236;
      } else {
        rgba[idx] = 45;
        rgba[idx + 1] = 52;
        rgba[idx + 2] = 54;
      }
      rgba[idx + 3] = 255;
    }
    const offWhiteRes = extractPaletteFromPixels(rgba, 4);
    expect(isNearWhiteColor(offWhiteRes.dominantColor)).toBe(false);
    expect(offWhiteRes.palette).toEqual(['#2d3436']);

    // 100% pure white image -> falls back to calm sage-teal
    const whiteRgba = new Uint8ClampedArray(10 * 4).fill(255);
    const whiteRes = extractPaletteFromPixels(whiteRgba, 4);
    expect(whiteRes.dominantColor).toBe(FALLBACK_BOOK_PALETTE[0]);
    expect(isNearWhiteColor(whiteRes.dominantColor)).toBe(false);
  });
});
