import { describe, it, expect } from 'vitest';
import { fitPage, legendHeight, CONTENT_H, ROW_H_MIN, ROW_H_MAX, LEGEND_COLS } from './pageFit';

const HOURS = 18; // the default 6:00–23:00 sheet

describe('fitPage', () => {
  it('gives an empty legend sheet much taller rows than the old 34px default', () => {
    const fit = fitPage({ hourCount: HOURS, legendEntries: 0 });
    expect(fit.rowH).toBeGreaterThan(46);
    expect(fit.rowH).toBeLessThanOrEqual(ROW_H_MAX);
  });

  it('keeps grid + legend within the printable page height', () => {
    for (const legendEntries of [0, 1, 5, 9, 12, 20, 40]) {
      const fit = fitPage({ hourCount: HOURS, legendEntries });
      const used = HOURS * fit.rowH + legendHeight(legendEntries, fit.legendCols, fit.barMm);
      // Only meaningful while rows are above the floor; below it we prefer
      // clipping the legend over an unreadably dense grid.
      if (fit.rowH > ROW_H_MIN) expect(used).toBeLessThanOrEqual(CONTENT_H);
    }
  });

  it('never grows rows as the legend grows', () => {
    let prev = Infinity;
    for (const legendEntries of [0, 3, 6, 9, 15, 30]) {
      const { rowH } = fitPage({ hourCount: HOURS, legendEntries });
      expect(rowH).toBeLessThanOrEqual(prev);
      prev = rowH;
    }
  });

  it('trades barcode height for row height once the legend gets long', () => {
    const few = fitPage({ hourCount: HOURS, legendEntries: 3 });
    const many = fitPage({ hourCount: HOURS, legendEntries: 24 });
    expect(few.barMm).toBe(7);
    expect(many.barMm).toBeLessThan(few.barMm);
  });

  // Regression: an earlier cut bought row height by adding legend columns, but a
  // barcode keeps its ~58mm width however narrow the column is, so neighbours
  // overlapped into each other's quiet zones and stopped scanning. Only three
  // full-width barcodes fit across the 196mm page, whatever the task count.
  it('never packs in more legend columns than a full-width barcode allows', () => {
    for (const legendEntries of [1, 6, 18, 60]) {
      expect(fitPage({ hourCount: HOURS, legendEntries }).legendCols).toBe(LEGEND_COLS);
    }
    expect(LEGEND_COLS).toBe(3);
  });

  it('keeps barcodes scannable — never shrinks below 5.5mm', () => {
    const fit = fitPage({ hourCount: HOURS, legendEntries: 200 });
    expect(fit.barMm).toBeGreaterThanOrEqual(5.5);
  });

  it('never drops rows below the original 34px density', () => {
    const fit = fitPage({ hourCount: 24, legendEntries: 100 });
    expect(fit.rowH).toBeGreaterThanOrEqual(ROW_H_MIN);
  });

  it('reserves room for the birthday line and all-day strip when present', () => {
    const without = fitPage({ hourCount: HOURS, legendEntries: 9 });
    const withBday = fitPage({ hourCount: HOURS, legendEntries: 9, hasBirthdays: true });
    const withBoth = fitPage({ hourCount: HOURS, legendEntries: 9, hasBirthdays: true, hasAllDayEvents: true });
    expect(withBday.rowH).toBeLessThanOrEqual(without.rowH);
    expect(withBoth.rowH).toBeLessThanOrEqual(withBday.rowH);
  });

  it('gives a shorter day taller rows', () => {
    const long = fitPage({ hourCount: 18, legendEntries: 6 });
    const short = fitPage({ hourCount: 10, legendEntries: 6 });
    expect(short.rowH).toBeGreaterThanOrEqual(long.rowH);
  });
});

describe('legendHeight', () => {
  it('is zero with no entries', () => {
    expect(legendHeight(0, 3, 9)).toBe(0);
  });

  // Regression: the first cut counted only the nominal barcode height and
  // ignored the quiet-zone margin JsBarcode adds on every side, under-counting
  // each legend row by ~19px and overflowing a busy sheet onto a second page.
  it('counts the quiet-zone margin around each barcode', () => {
    const PX_PER_MM = 96 / 25.4;
    const rendered = legendHeight(1, 3, 6.5) - legendHeight(0, 3, 6.5);
    expect(rendered).toBeGreaterThan(6.5 * PX_PER_MM + 15);
  });

  it('grows one row at a time as columns fill', () => {
    const oneRow = legendHeight(3, 3, 9);
    const twoRows = legendHeight(4, 3, 9);
    expect(legendHeight(1, 3, 9)).toBe(oneRow);
    expect(twoRows).toBeGreaterThan(oneRow);
  });
});
