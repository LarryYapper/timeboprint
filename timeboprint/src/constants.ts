import { createBlock, type Block, type Settings } from './core/model';

// Earthy, editorial-paper category colors for the skeleton.
export const CATEGORY = {
  sleep: '#efe7d4',
  meal: '#e3cd9a',
  routineRed: '#b86a48',
  routineGreen: '#5f7d5c',
  routineBlue: '#4a6076',
  recharge: '#dcb89a',
  relax: '#cdd6c5',
  anki: '#e7d8c4',
} as const;

// Earthy, print-safe palette for Todoist/manual task blocks — each separable
// for the recolor algorithm, all in the warm editorial family.
export const TASK_PALETTE = [
  '#c45b3c', '#d99a3f', '#7a8c4f', '#3f7c87', '#8a6a78',
  '#b0613a', '#4f7d63', '#a8453f', '#5a7088', '#9c6a7a',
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
