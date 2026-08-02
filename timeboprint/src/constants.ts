import { createBlock, type Block, type Settings } from './core/model';

// Category colors lifted from the original paper Timeboxing 6.0 sheet:
// golden sleep, tomato morning routine, pale-yellow meals, salmon recharge,
// green evening routine, royal-blue night routine, sage relax, pale-peach Anki.
// Labels auto-pick light/dark ink for contrast (see readableInk).
export const CATEGORY = {
  sleep: '#f5c443',
  meal: '#fbdd87',
  routineRed: '#df4a33',
  routineGreen: '#4f8c52',
  routineBlue: '#3f63d6',
  recharge: '#f8c9b1',
  relax: '#d7e3dc',
  anki: '#f8e7d7',
} as const;

// Task palette derived from the paper sheet's hues (red · gold · green · blue ·
// salmon) extended into a full 10-stop wheel so the recolor algorithm can keep
// touching blocks distinct. Label ink auto-contrasts per fill.
export const TASK_PALETTE = [
  '#df4a33', '#e87b3e', '#f3a93f', '#f5c443', '#8aae4f',
  '#4f8c52', '#3f9e92', '#3f63d6', '#7d6bb5', '#cf6f86',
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
  createBlock({ label: 'Spánek', startMin: h(23), endMin: h(24), colStart: 0, colSpan: 4, color: CATEGORY.sleep, source: 'skeleton' }),
];

export const DEFAULT_SETTINGS: Settings = {
  skeleton: DEFAULT_SKELETON,
  categories: Object.entries(CATEGORY).map(([name, color]) => ({ name, color })),
  taskPalette: TASK_PALETTE,
  deselectedCalendars: [],
  excludedTodoistProjects: ['Zvykovník'],
  assignedOnlyProjects: ['Delegované úkoly'],
  birthdayCalendar: '🥳 Přání k narozeninám',
  igorHost: 'igor.local',
};
