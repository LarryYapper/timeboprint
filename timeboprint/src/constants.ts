import { createBlock, type Block, type Settings } from './core/model';

// 6.0 category colors (sampled from the template).
export const CATEGORY = {
  sleep: '#ffe08a',
  meal: '#ffd56b',
  routineRed: '#e0492f',
  routineGreen: '#4f7d4f',
  routineBlue: '#3f6fd0',
  recharge: '#f6b89e',
  relax: '#cfe0d6',
  anki: '#fbe3d4',
} as const;

// Vibrant, print-friendly palette for Todoist/manual task blocks.
// Chosen to contrast with the muted skeleton colors above.
export const TASK_PALETTE = [
  '#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93',
  '#ff924c', '#52a675', '#c5283d', '#2ec4b6', '#e36bae',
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
