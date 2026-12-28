// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CATEGORY, DEFAULT_SETTINGS } from '../shared/defaults.ts';
import { createFileStore, type FileStore } from './store.ts';

describe('server/store', () => {
  let dir: string;
  let store: FileStore;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timeboprint-store-'));
    store = createFileStore(dir);
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('creates a new day from skeleton defaults and persists edits atomically', async () => {
    const first = await store.getDay('2026-06-07');
    expect(first.created).toBe(true);
    expect(first.doc.blocks.length).toBeGreaterThan(0);
    expect(first.doc.blocks.every((b) => b.source === 'skeleton')).toBe(true);

    await store.saveDay({
      ...first.doc,
      blocks: [
        ...first.doc.blocks,
        { id: 'm1', label: 'Deep work', startMin: 540, endMin: 600, color: '#df4a33', source: 'manual' },
      ],
      hiddenTodoistIds: ['t-hide'],
    });

    const reloaded = await store.getDay('2026-06-07');
    expect(reloaded.created).toBe(false);
    expect(reloaded.doc.blocks.some((b) => b.id === 'm1')).toBe(true);
    expect(reloaded.doc.hiddenTodoistIds).toEqual(['t-hide']);
  });

  it('rejects invalid date strings to prevent path traversal', async () => {
    await expect(store.getDay('../secrets')).rejects.toThrow(/Invalid date/);
  });

  it('rolls skeleton forward to today and future days while leaving past days and non-skeleton blocks untouched', async () => {
    const past = await store.getOrCreateDay('2026-06-06');
    await store.saveDay({
      ...past,
      blocks: [{ id: 'past-skel', label: 'Old Routine', startMin: 420, endMin: 480, color: '#df4a33', source: 'skeleton' }],
    });

    const today = await store.getOrCreateDay('2026-06-07');
    await store.saveDay({
      ...today,
      blocks: [
        ...today.blocks,
        { id: 'td1', label: 'Keep task', startMin: 540, endMin: 570, color: '#4f8c52', source: 'todoist', sourceId: 'task-1' },
      ],
    });

    await store.saveSettings({
      skeleton: [
        { id: 'new-sk', label: 'Updated Morning', startMin: 420, endMin: 480, color: '#f5c443', source: 'skeleton' },
      ],
    });

    const res = await store.rollForwardSkeleton('2026-06-07');
    expect(res.updatedDates).toEqual(['2026-06-07']);
    expect(res.activeDay?.blocks.some((b) => b.label === 'Updated Morning')).toBe(true);
    expect(res.activeDay?.blocks.some((b) => b.id === 'td1')).toBe(true);

    const pastAfter = await store.getOrCreateDay('2026-06-06');
    expect(pastAfter.blocks.map((b) => b.label)).toEqual(['Old Routine']);
  });

  it('migrates legacy localStorage settings and days into server storage', async () => {
    const res = await store.importLegacyLocalStorage({
      settings: {
        todoistToken: 'TD_TOK',
        googleClientId: 'GC_ID',
        birthdayCalendar: 'Birthdays',
        excludedTodoistProjects: ['Zvykovník'],
        assignedOnlyProjects: ['Delegované úkoly'],
        deselectedCalendars: ['Holidays'],
        skeleton: [
          { id: 's1', label: 'Sleep', startMin: 1380, endMin: 1439, color: '#efe7d4', source: 'skeleton' },
        ],
      },
      days: {
        '2026-06-07': {
          date: '2026-06-07',
          startHour: 6,
          endHour: 23,
          title: 'Timeboxing',
          quote: 'Quote',
          blocks: [{ id: 'm1', label: 'Work', startMin: 540, endMin: 600, color: '#df4a33', source: 'manual' }],
        },
      },
    });

    expect(res.migratedSettings).toBe(true);
    expect(res.importedDays).toBe(1);

    const settings = await store.getSettings();
    expect(settings.skeleton[0].endMin).toBe(1440);
    expect(settings.skeleton[0].color).toBe(CATEGORY.sleep);
    expect(settings.legacyExcludedProjectNames).toEqual(['Zvykovník']);
    expect(settings.legacyDeselectedCalendarNames).toEqual(['Holidays']);

    const secrets = await store.getSecrets();
    expect(secrets.todoistToken).toBe('TD_TOK');
    expect(secrets.googleClientId).toBe('GC_ID');
  });

  it('auto-upgrades the legacy 10-color task palette to the reworked default while preserving custom palettes', async () => {
    await store.saveSettings({
      taskPalette: [
        '#df4a33', '#e87b3e', '#f3a93f', '#f5c443', '#8aae4f',
        '#4f8c52', '#3f9e92', '#3f63d6', '#7d6bb5', '#cf6f86',
      ],
    });
    expect((await store.getSettings()).taskPalette).toEqual(DEFAULT_SETTINGS.taskPalette);

    await store.saveSettings({ taskPalette: ['#111111', '#222222'] });
    expect((await store.getSettings()).taskPalette).toEqual(['#111111', '#222222']);
  });
});
