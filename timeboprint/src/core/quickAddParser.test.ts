import { describe, it, expect } from 'vitest';
import {
  applyHashAutocomplete,
  detectHashAutocomplete,
  parseQuickAdd,
  type QuickAddContext,
} from './quickAddParser';
import type { TodoistProjectDTO } from '../../shared/types.ts';

const PROJECTS: TodoistProjectDTO[] = [
  { id: 'p-inbox', name: 'Inbox', color: '#808080', isInboxProject: true },
  { id: 'p-work', name: 'Work', color: '#4073ff' },
  { id: 'p-del', name: '👥 Delegované úkoly', color: '#ff9933' },
];

const CTX: QuickAddContext = {
  defaultStartMin: 9 * 60,
  defaultDurationMin: 30,
  dayStartMin: 6 * 60,
  dayEndMin: 24 * 60,
  projects: PROJECTS,
};

describe('parseQuickAdd', () => {
  it('preserves bare numbers inside titles when not a trailing duration', () => {
    const out = parseQuickAdd('Read chapter 4', CTX);
    expect(out.label).toBe('Read chapter 4');
    expect(out.startMin).toBe(9 * 60);
    expect(out.durationMin).toBe(30);
    expect(out.hasExplicitDuration).toBe(false);
  });

  it('accumulates spaced multi-part durations like "1h 45m"', () => {
    const out = parseQuickAdd('Deep work 1h 45m', CTX);
    expect(out.label).toBe('Deep work');
    expect(out.durationMin).toBe(105);

    const withTime = parseQuickAdd('Call Bob 17:00 1h 45m', CTX);
    expect(withTime.label).toBe('Call Bob');
    expect(withTime.startMin).toBe(17 * 60);
    expect(withTime.durationMin).toBe(105);
  });

  it('supports "task - time - number" where trailing number is duration in minutes', () => {
    const dashed = parseQuickAdd('Do laundry - 17:00 - 45', CTX);
    expect(dashed.label).toBe('Do laundry');
    expect(dashed.startMin).toBe(17 * 60);
    expect(dashed.durationMin).toBe(45);

    const spaced = parseQuickAdd('Do laundry 1700 60', CTX);
    expect(spaced.label).toBe('Do laundry');
    expect(spaced.startMin).toBe(17 * 60);
    expect(spaced.durationMin).toBe(60);

    const keepsTitleNumber = parseQuickAdd('Read chapter 4 17:00 45', CTX);
    expect(keepsTitleNumber.label).toBe('Read chapter 4');
    expect(keepsTitleNumber.startMin).toBe(17 * 60);
    expect(keepsTitleNumber.durationMin).toBe(45);
  });

  it('parses start time, duration with units, priority, and #project tokens', () => {
    const out = parseQuickAdd('Deep work at 17:00 for 1h30m #Work !p1', CTX);
    expect(out.label).toBe('Deep work');
    expect(out.startMin).toBe(17 * 60);
    expect(out.durationMin).toBe(90);
    expect(out.priority).toBe(1);
    expect(out.hasHashTrigger).toBe(true);
    expect(out.matchedProject?.id).toBe('p-work');
  });

  it('parses time ranges and decimal hour durations', () => {
    const range = parseQuickAdd('Standup 10:00-10:45', CTX);
    expect(range.label).toBe('Standup');
    expect(range.startMin).toBe(10 * 60);
    expect(range.durationMin).toBe(45);

    const dec = parseQuickAdd('Write docs 1.5h 1400 p2', CTX);
    expect(dec.label).toBe('Write docs');
    expect(dec.startMin).toBe(14 * 60);
    expect(dec.durationMin).toBe(90);
    expect(dec.priority).toBe(2);
  });

  it('parses bracketed multi-word project names', () => {
    const out = parseQuickAdd('Assign review #[Delegované úkoly]', CTX);
    expect(out.label).toBe('Assign review');
    expect(out.hasHashTrigger).toBe(true);
    expect(out.matchedProject?.id).toBe('p-del');
  });
});

describe('hash autocomplete', () => {
  it('detects active #query and inserts simple or bracketed project tokens', () => {
    const m = detectHashAutocomplete('Review #wo', 10);
    expect(m).toEqual({ query: 'wo', replaceStart: 7, replaceEnd: 10 });

    const appliedSimple = applyHashAutocomplete('Review #wo', m!, PROJECTS[1]);
    expect(appliedSimple.nextText).toBe('Review #Work ');

    const appliedMulti = applyHashAutocomplete('Review #de', { query: 'de', replaceStart: 7, replaceEnd: 10 }, PROJECTS[2]);
    expect(appliedMulti.nextText).toBe('Review #[👥 Delegované úkoly] ');
  });
});
