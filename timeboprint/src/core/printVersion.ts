import type { DayDoc, PrintRecord } from '../../shared/types.ts';

export function formatPrintVersion(index: number): string {
  return `v1.${Math.max(0, Math.trunc(index))}`;
}

function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

/** Stable fingerprint of everything that ends up on the printed page. */
export function printFingerprint(doc: DayDoc): string {
  const blocks = [...doc.blocks]
    .map((b) => [b.label, b.startMin, b.endMin, b.color, b.source, b.coverUrl ?? ''].join('\u241f'))
    .sort();
  const movies = (doc.movies ?? []).map((m) => `${m.tmdbId}`).sort();
  return hashString(
    [doc.startHour, doc.endHour, doc.title, doc.quote, blocks.join('\u241e'), movies.join(',')].join('\u241d'),
  );
}

export type PrintVersionState = 'new' | 'printed' | 'changed';

export interface PrintVersionInfo {
  /** Version the badge (and next print) shows. */
  current: string;
  state: PrintVersionState;
  /** Version currently on paper, if any. */
  lastPrinted: string | null;
}

/**
 * - Never printed → v1.0 ('new').
 * - Unchanged since the last print → that printed version ('printed'), so screen matches paper.
 * - Edited since the last print → next version ('changed'); printing it records a new version.
 */
export function resolvePrintVersion(doc: DayDoc): PrintVersionInfo {
  const history: PrintRecord[] = doc.printHistory ?? [];
  if (history.length === 0) {
    return { current: formatPrintVersion(0), state: 'new', lastPrinted: null };
  }
  const lastIdx = history.length - 1;
  const lastPrinted = formatPrintVersion(lastIdx);
  if (history[lastIdx].fingerprint === printFingerprint(doc)) {
    return { current: lastPrinted, state: 'printed', lastPrinted };
  }
  return { current: formatPrintVersion(history.length), state: 'changed', lastPrinted };
}

/** Append a print record unless the content is identical to the last print (a reprint keeps its version). */
export function appendPrintRecord(doc: DayDoc, at: Date): PrintRecord[] | null {
  const history = doc.printHistory ?? [];
  const fingerprint = printFingerprint(doc);
  if (history.length > 0 && history[history.length - 1].fingerprint === fingerprint) return null;
  return [...history, { at: at.toISOString(), fingerprint }];
}
