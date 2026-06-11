import { createBlock, type Block, type Settings } from './core/model';

// Muted, harmonious category colors for the skeleton (Swiss-calm).
export const CATEGORY = {
  sleep: '#e9e3d2',
  meal: '#f0d9a8',
  routineRed: '#c6593f',
  routineGreen: '#5b7d63',
  routineBlue: '#43618f',
  recharge: '#e6c2ad',
  relax: '#cdd8cf',
  anki: '#ecdccd',
} as const;

// Distinct, print-safe palette for Todoist/manual task blocks.
export const TASK_PALETTE = [
  '#e2574c', '#e8a13a', '#6ea84f', '#3f7cac', '#7a5ea6',
  '#d97742', '#3f9a8c', '#b0405a', '#5a8fb0', '#c96e9e',
];

const h = (n: number) => n * 60;

export const DEFAULT_SKELETON: Block[] = [
  createBlock({ label: 'Spánek', startMin: h(6), endMin: h(7), colStart: 0, colSpan: 4, color: CATEGORY.sleep, source: 'skeleton' }),
  createBlock({ label: 'Ranní rutina', startMin: h(7), endMin: h(8) + 30, colStart: 0, colSpan: 3, color: CATEGORY.routineRed, source: 'skeleton' }),
  createBlock({ label: 'Snídaně', startMin: h(7), endMin: h(8), colStart: 3, colSpan: 1, color: CATEGORY.meal, source: 'skeleton' }),
  createBlock({ label: 'Oběd', startMin: h(12), endMin: h(13), colStart: 0, colSpan: 3, color: CATEGORY.meal, source: 'skeleton' }),
  createBlock({ label: 'Večeře', startMin: h(18), endMin: h(19), colStart: 0, colSpan: 3, color: CATEGORY.meal, source: 'skeleton' }),
  createBlock({ label: 'Večerní rutina', startMin: h(20), endMin: h(21), colStart: 0, colSpan: 3, color: CATEGORY.routineGreen, source: 'skeleton' }),
  createBlock({ label: 'Noční rutina', startMin: h(22), endMin: h(23), colStart: 0, colSpan: 3, color: CATEGORY.routineBlue, source: 'skeleton' }),
  createBlock({ label: 'Spánek', startMin: h(23), endMin: h(23) + 59, colStart: 0, colSpan: 4, color: CATEGORY.sleep, source: 'skeleton' }),
];

export const DEFAULT_SETTINGS: Settings = {
  skeleton: DEFAULT_SKELETON,
  categories: Object.entries(CATEGORY).map(([name, color]) => ({ name, color })),
  taskPalette: TASK_PALETTE,
  deselectedCalendars: [],
  excludedTodoistProjects: ['Zvykovník'],
};
