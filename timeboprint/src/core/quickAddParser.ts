import { clamp, MIN_BLOCK, normalizeName, snapMinutes } from '../../shared/date.ts';
import type { TodoistProjectDTO } from '../../shared/types.ts';

export interface QuickAddContext {
  defaultStartMin: number;
  defaultDurationMin: number;
  dayStartMin: number;
  dayEndMin: number;
  projects: TodoistProjectDTO[];
}

export interface QuickAddParsed {
  label: string;
  startMin: number;
  durationMin: number;
  hasExplicitTime: boolean;
  hasExplicitDuration: boolean;
  priority: 1 | 2 | 3 | 4 | null;
  hasHashTrigger: boolean;
  matchedProject: TodoistProjectDTO | null;
}

export interface HashAutocompleteMatch {
  query: string;
  replaceStart: number;
  replaceEnd: number;
}

const SEPARATOR_DASH_RE = /^[-–—]$/;

function parseClockToken(token: string): number | null {
  const colon = token.match(/^(\d{1,2}):(\d{2})$/);
  if (colon) {
    const h = Number(colon[1]);
    const m = Number(colon[2]);
    if (h <= 23 && m <= 59) return h * 60 + m;
    return null;
  }
  const mil = token.match(/^([01]\d|2[0-3])([0-5]\d)$/);
  if (mil) {
    return Number(mil[1]) * 60 + Number(mil[2]);
  }
  return null;
}

function parseRawDurationToken(token: string): number | null {
  const hm = token.match(/^(\d+)h(\d{1,2})m?(?:in)?$/i);
  if (hm) {
    const mins = Number(hm[1]) * 60 + Number(hm[2]);
    return mins > 0 ? mins : null;
  }
  const hOnly = token.match(/^(\d+(?:[.,]\d+)?)h(?:r|rs|ours?)?$/i);
  if (hOnly) {
    const hours = Number.parseFloat(hOnly[1].replace(',', '.'));
    if (Number.isFinite(hours) && hours > 0) {
      return Math.round(hours * 60);
    }
    return null;
  }
  const mOnly = token.match(/^(\d+(?:[.,]\d+)?)m(?:in|ins|inutes?)?$/i);
  if (mOnly) {
    const mins = Number.parseFloat(mOnly[1].replace(',', '.'));
    return Number.isFinite(mins) && mins > 0 ? mins : null;
  }
  return null;
}

export function matchProjectQuery(query: string, projects: TodoistProjectDTO[]): TodoistProjectDTO | null {
  const needle = normalizeName(query);
  if (!needle) return null;
  const exact = projects.find((p) => normalizeName(p.name) === needle);
  if (exact) return exact;
  const prefix = projects.find((p) => normalizeName(p.name).startsWith(needle));
  if (prefix) return prefix;
  return projects.find((p) => normalizeName(p.name).includes(needle)) ?? null;
}

export function parseQuickAdd(input: string, ctx: QuickAddContext): QuickAddParsed {
  let hasHashTrigger = false;
  let matchedProject: TodoistProjectDTO | null = null;

  const stripped = input.replace(/#\[([^\]]*)\]/g, (_full, inner: string) => {
    hasHashTrigger = true;
    const m = matchProjectQuery(inner, ctx.projects);
    if (m) matchedProject = m;
    return ' ';
  });

  const tokens = stripped.trim().split(/\s+/).filter(Boolean);
  const labelItems: Array<{ text: string; afterTime: boolean }> = [];

  let startMin = ctx.defaultStartMin;
  let durationMin = ctx.defaultDurationMin;
  let rawUnitDurMin = 0;
  let hasExplicitTime = false;
  let hasExplicitDuration = false;
  let priority: 1 | 2 | 3 | 4 | null = null;

  for (const tok of tokens) {
    if (tok.startsWith('#')) {
      hasHashTrigger = true;
      const body = tok.slice(1);
      if (body) {
        const m = matchProjectQuery(body, ctx.projects);
        if (m) matchedProject = m;
      }
      continue;
    }

    const priMatch = tok.match(/^!?p([1-4])$/i);
    if (priMatch) {
      priority = Number(priMatch[1]) as 1 | 2 | 3 | 4;
      continue;
    }

    const rangeMatch = tok.match(/^(\d{1,2}:\d{2}|\d{4})[-–](\d{1,2}:\d{2}|\d{4})$/);
    if (rangeMatch && !hasExplicitTime) {
      const s = parseClockToken(rangeMatch[1]);
      const e = parseClockToken(rangeMatch[2]);
      if (s != null && e != null && e > s) {
        startMin = snapMinutes(s);
        durationMin = Math.max(MIN_BLOCK, snapMinutes(e - s));
        hasExplicitTime = true;
        hasExplicitDuration = true;
        continue;
      }
    }

    const rawDur = parseRawDurationToken(tok);
    if (rawDur != null) {
      rawUnitDurMin += rawDur;
      durationMin = Math.max(MIN_BLOCK, snapMinutes(rawUnitDurMin));
      hasExplicitDuration = true;
      if (labelItems.length > 0 && labelItems[labelItems.length - 1].text.toLowerCase() === 'for') {
        labelItems.pop();
      }
      continue;
    }

    if (!hasExplicitTime) {
      const clock = parseClockToken(tok);
      if (clock != null) {
        startMin = snapMinutes(clock);
        hasExplicitTime = true;
        if (labelItems.length > 0 && labelItems[labelItems.length - 1].text.toLowerCase() === 'at') {
          labelItems.pop();
        }
        continue;
      }
    }

    labelItems.push({ text: tok, afterTime: hasExplicitTime });
  }

  // Support trailing bare number duration: "task - time - 45" or "Do laundry 45"
  while (labelItems.length > 0 && SEPARATOR_DASH_RE.test(labelItems[labelItems.length - 1].text)) {
    labelItems.pop();
  }
  if (!hasExplicitDuration && labelItems.length > 1) {
    const last = labelItems[labelItems.length - 1];
    if (/^\d{1,3}$/.test(last.text)) {
      const n = Number(last.text);
      const validAfterTime = last.afterTime && n >= 1 && n <= 720;
      const validMultiple = n >= 10 && n <= 480 && n % 5 === 0;
      if (validAfterTime || validMultiple) {
        durationMin = Math.max(MIN_BLOCK, snapMinutes(n));
        hasExplicitDuration = true;
        labelItems.pop();
      }
    }
  }

  while (labelItems.length > 0 && SEPARATOR_DASH_RE.test(labelItems[0].text)) {
    labelItems.shift();
  }
  while (labelItems.length > 0 && SEPARATOR_DASH_RE.test(labelItems[labelItems.length - 1].text)) {
    labelItems.pop();
  }

  const clampedStart = clamp(snapMinutes(startMin), ctx.dayStartMin, ctx.dayEndMin - MIN_BLOCK);
  const clampedDur = clamp(snapMinutes(durationMin), MIN_BLOCK, ctx.dayEndMin - clampedStart);

  return {
    label: labelItems.map((i) => i.text).join(' ').trim(),
    startMin: clampedStart,
    durationMin: clampedDur,
    hasExplicitTime,
    hasExplicitDuration,
    priority,
    hasHashTrigger,
    matchedProject,
  };
}

export function detectHashAutocomplete(text: string, caret: number): HashAutocompleteMatch | null {
  const before = text.slice(0, caret);
  const bracketed = before.match(/(?:^|\s)(#\[([^\]]*))$/);
  if (bracketed) {
    const token = bracketed[1];
    return {
      query: bracketed[2],
      replaceStart: caret - token.length,
      replaceEnd: caret,
    };
  }
  const plain = before.match(/(?:^|\s)(#([^\s#\]]*))$/);
  if (plain) {
    const token = plain[1];
    return {
      query: plain[2],
      replaceStart: caret - token.length,
      replaceEnd: caret,
    };
  }
  return null;
}

export function applyHashAutocomplete(
  text: string,
  match: HashAutocompleteMatch,
  project: TodoistProjectDTO,
): { nextText: string; nextCaret: number } {
  const simple = /^[\p{L}\p{N}_-]+$/u.test(project.name);
  const inserted = simple ? `#${project.name} ` : `#[${project.name}] `;
  const tail = text.slice(match.replaceEnd).replace(/^\s+/, '');
  const nextText = `${text.slice(0, match.replaceStart)}${inserted}${tail}`;
  const nextCaret = match.replaceStart + inserted.length;
  return { nextText, nextCaret };
}
