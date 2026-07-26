/**
 * Parsing for the one-line block creator ("time · label · minutes"), shared by
 * the toolbar button, the "Q" shortcut, and clicking an empty grid cell. Pure and
 * DOM-free so both the store and the UI can use it.
 */

/** Format minutes-from-midnight as bare "HHMM" digits for the creator's prefill. */
export function hhmm(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}`;
}

/**
 * Parse a time with no colon required:
 *   "9" / "09" → 09:00,  "930" → 09:30,  "0930"/"09:30" → 09:30.
 * Returns minutes-from-midnight, or null if unparseable.
 */
export function parseTime(input: string): number | null {
  const s = input.trim();
  let h: number, m: number;
  const colon = s.match(/^(\d{1,2}):(\d{2})$/);
  if (colon) {
    h = Number(colon[1]); m = Number(colon[2]);
  } else if (/^\d{1,4}$/.test(s)) {
    if (s.length <= 2) { h = Number(s); m = 0; }
    else if (s.length === 3) { h = Number(s.slice(0, 1)); m = Number(s.slice(1)); }
    else { h = Number(s.slice(0, 2)); m = Number(s.slice(2)); }
  } else {
    return null;
  }
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Parse one "time label minutes" entry, e.g. "1700 Do laundry 60" →
 * { startMin: 1020, label: 'Do laundry', durMin: 60 }.
 *   - first token  = the (colon-free) start time (required)
 *   - trailing pure-number token = duration in minutes (optional, default 15)
 *   - everything in between = label (optional, default "New")
 * Returns null when the time token is unparseable.
 */
export function parseEntry(input: string): { startMin: number; label: string; durMin: number } | null {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const startMin = parseTime(tokens[0]);
  if (startMin == null) return null;
  let rest = tokens.slice(1);
  let durMin = 15;
  const last = rest[rest.length - 1];
  if (last != null && /^\d+$/.test(last) && Number(last) > 0) {
    durMin = Number(last);
    rest = rest.slice(0, -1);
  }
  return { startMin, label: rest.join(' ').trim() || 'New', durMin };
}
