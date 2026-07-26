import { describe, it, expect, beforeEach } from 'vitest';
import { usePlanner } from './usePlanner';

beforeEach(() => { localStorage.clear(); usePlanner.getState().openDate('2026-06-03'); });

describe('openCreator', () => {
  it('prefills with the given time as bare "HHMM "', () => {
    usePlanner.getState().openCreator(9 * 60 + 30);
    expect(usePlanner.getState().creatorPrefill).toBe('0930 ');
  });

  it('falls back to the start of the day with no argument', () => {
    usePlanner.getState().openCreator();
    expect(usePlanner.getState().creatorPrefill).toBe('0600 '); // default day starts 06:00
  });

  it('snaps the prefilled time down to the 15-minute grid', () => {
    usePlanner.getState().openCreator(10 * 60 + 7);
    expect(usePlanner.getState().creatorPrefill).toBe('1000 ');
  });

  it('clamps a time past the end of the day back inside it', () => {
    usePlanner.getState().openCreator(30 * 60);
    expect(usePlanner.getState().creatorPrefill).toBe('2345 '); // last quarter of the 23:00 row
  });
});

describe('commitCreator', () => {
  it('creates the parsed block and closes the popup', () => {
    usePlanner.getState().openCreator(8 * 60);
    const before = usePlanner.getState().doc!.blocks.length;
    usePlanner.getState().commitCreator('1015 Focus 30');
    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(usePlanner.getState().doc!.blocks.length).toBe(before + 1);
    expect(added.startMin).toBe(10 * 60 + 15);
    expect(added.endMin - added.startMin).toBe(30);
    expect(added.label).toBe('Focus');
    expect(added.source).toBe('manual');
    expect(usePlanner.getState().creatorPrefill).toBeNull();
  });

  it('keeps the whole block inside the printed day', () => {
    usePlanner.getState().commitCreator('2345 Late 120'); // only 15 min left before 24:00
    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.startMin).toBe(23 * 60 + 45);
    expect(added.endMin - added.startMin).toBe(15);
  });

  it('creates nothing on an unparseable entry but still closes', () => {
    usePlanner.getState().openCreator(9 * 60);
    const before = usePlanner.getState().doc!.blocks.length;
    usePlanner.getState().commitCreator('nonsense');
    expect(usePlanner.getState().doc!.blocks.length).toBe(before);
    expect(usePlanner.getState().creatorPrefill).toBeNull();
  });
});

describe('cancelCreator', () => {
  it('closes the popup without creating a block', () => {
    usePlanner.getState().openCreator(9 * 60);
    const before = usePlanner.getState().doc!.blocks.length;
    usePlanner.getState().cancelCreator();
    expect(usePlanner.getState().creatorPrefill).toBeNull();
    expect(usePlanner.getState().doc!.blocks.length).toBe(before);
  });
});
