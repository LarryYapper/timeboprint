import type { DayDoc } from '../core/model';

// IGOR is a small ESP8266 desk timer on the LAN. This app owns the plan (it lives
// in localStorage), so the browser pushes it; the device holds its own NTP clock
// and works out block transitions itself. That keeps IGOR running with the laptop
// shut, and means nothing here needs to know about timers or animations.

export const DEFAULT_IGOR_HOST = 'igor.local';
export const MAX_IGOR_BLOCKS = 24;   // device-side fixed array
export const IGOR_LABEL_MAX = 24;    // device folds to ASCII and trims to 16

export interface IgorBlock {
  s: number;   // start, minutes from local midnight
  e: number;   // end
  l: string;   // label
}

export interface IgorPlan {
  date: string;   // YYYY-MM-DD, so the device can reject a stale plan
  blocks: IgorBlock[];
}

/**
 * Today's actionable blocks, or null when `doc` is not today's sheet.
 *
 * Skeleton blocks are the recurring routine template (sleep, meals, rutina).
 * They are dropped: a 6-hour Spánek block would otherwise announce itself at
 * 23:00 and start a 6-hour countdown.
 */
export function buildPlanPayload(doc: DayDoc | null, today: string): IgorPlan | null {
  if (!doc || doc.date !== today) return null;
  const blocks = doc.blocks
    .filter((b) => b.source !== 'skeleton')
    .filter((b) => b.endMin > b.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.colStart - b.colStart)
    .slice(0, MAX_IGOR_BLOCKS)
    .map((b) => ({ s: b.startMin, e: b.endMin, l: b.label.slice(0, IGOR_LABEL_MAX) }));
  return { date: doc.date, blocks };
}

/**
 * Send a plan to the device. Sent as text/plain so the cross-origin POST stays a
 * simple request — an application/json body would trigger a CORS preflight, which
 * the device would then have to answer.
 */
export async function pushPlan(plan: IgorPlan, host: string = DEFAULT_IGOR_HOST): Promise<void> {
  const res = await fetch(`http://${host}/api/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(plan),
  });
  if (!res.ok) throw new Error(`IGOR responded ${res.status}`);
}
