import type { Block, Settings, WatchDefaultTimes, WellbeingSettings } from './types.ts';

export const CATEGORY = {
  sleep: '#e6c276',
  meal: '#eca621',
  routineRed: '#e85e4b',
  routineGreen: '#4c7e41',
  routineBlue: '#153a7e',
  recharge: '#eb7e61',
  relax: '#588985',
  anki: '#c09245',
} as const;

export const TASK_PALETTE = [
  '#d23830', '#e27e1c', '#707e31', '#44b961',
  '#0d939f', '#0f97d1', '#3077b5', '#d54583', '#a3451f',
];

export interface TaskPalettePreset {
  id: string;
  nameCs: string;
  nameEn: string;
  colors: string[];
}

export const TASK_PALETTE_PRESETS: TaskPalettePreset[] = [
  {
    id: 'risograph',
    nameCs: 'Risograph / Bauhaus',
    nameEn: 'Risograph / Bauhaus',
    colors: [...TASK_PALETTE],
  },
  {
    id: 'swiss-bold',
    nameCs: 'Švýcarský kontrast',
    nameEn: 'Swiss Bold',
    colors: ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4f46e5'],
  },
  {
    id: 'nordic-calm',
    nameCs: 'Severský klid',
    nameEn: 'Nordic Calm',
    colors: ['#4a7c8c', '#6b8f71', '#b57b5b', '#7b6d8d', '#c29b54', '#56758f', '#8e6b74', '#4e8a7d'],
  },
  {
    id: 'botanical',
    nameCs: 'Botanický inkoust',
    nameEn: 'Botanical Ink',
    colors: ['#2d6a4f', '#52796f', '#bc6c25', '#9b2226', '#3d5a80', '#606c38', '#8338ec', '#b56576'],
  },
  {
    id: 'terracotta',
    nameCs: 'Teplá terakota',
    nameEn: 'Warm Terracotta',
    colors: ['#c85a32', '#d9822b', '#a63d40', '#6c7a4e', '#3c6e71', '#8d5b4c', '#b86f52', '#4a5759'],
  },
  {
    id: 'mono-coral',
    nameCs: 'Grafit & korál',
    nameEn: 'Graphite & Coral',
    colors: ['#dc584c', '#27272a', '#52525b', '#0d9488', '#3f3f46', '#e07a5f', '#71717a', '#1d4ed8'],
  },
];

export const DEFAULT_TITLE = 'Timeboxing';
export const DEFAULT_QUOTE =
  '„What I do everyday matters more than what I do once in a while." – Gretchen Rubin';

const h = (n: number) => n * 60;

export const DEFAULT_SKELETON: Block[] = [
  { id: 'skel-sleep-am', label: 'Spánek', startMin: h(6), endMin: h(7), color: CATEGORY.sleep, source: 'skeleton' },
  { id: 'skel-morning', label: 'Ranní rutina', startMin: h(7), endMin: h(8) + 30, color: CATEGORY.routineRed, source: 'skeleton' },
  { id: 'skel-breakfast', label: 'Snídaně', startMin: h(7), endMin: h(8), color: CATEGORY.meal, source: 'skeleton' },
  { id: 'skel-lunch', label: 'Oběd', startMin: h(12), endMin: h(13), color: CATEGORY.meal, source: 'skeleton' },
  { id: 'skel-dinner', label: 'Večeře', startMin: h(18), endMin: h(19), color: CATEGORY.meal, source: 'skeleton' },
  { id: 'skel-evening', label: 'Večerní rutina', startMin: h(20), endMin: h(21), color: CATEGORY.routineGreen, source: 'skeleton' },
  { id: 'skel-night', label: 'Noční rutina', startMin: h(22), endMin: h(23), color: CATEGORY.routineBlue, source: 'skeleton' },
  { id: 'skel-sleep-pm', label: 'Spánek', startMin: h(23), endMin: h(24), color: CATEGORY.sleep, source: 'skeleton' },
];

export const DEFAULT_WATCH_TIMES: WatchDefaultTimes = {
  morning: h(8),
  afternoon: h(14),
  evening: h(20),
};

export const DEFAULT_WELLBEING: WellbeingSettings = {
  enabled: true,
  maxWorkStreakMin: 120,
  minBreakMin: 15,
  maxHungerGapMin: 210,
  requireAfternoonSnack: true,
  requireEveningSnack: true,
  prePrintCheck: true,
};

export const DEFAULT_SETTINGS: Settings = {
  language: 'cs',
  tvTitleLanguage: 'en',
  tvDefaultTimes: DEFAULT_WATCH_TIMES,
  wellbeing: DEFAULT_WELLBEING,
  tvShows: [],
  books: [],
  movieWatchlist: [],
  skeleton: DEFAULT_SKELETON,
  taskPalette: TASK_PALETTE,
  defaultStartHour: 6,
  defaultEndHour: 23,
  defaultTitle: DEFAULT_TITLE,
  defaultQuote: DEFAULT_QUOTE,
  hiddenCalendarIds: [],
  birthdayCalendarName: '🥳 Přání k narozeninám',
  todoistProjectRules: {},
  todoistOpenTarget: 'desktop',
  legacyExcludedProjectNames: ['Zvykovník'],
  legacyAssignedOnlyProjectNames: ['Delegované úkoly'],
  legacyDeselectedCalendarNames: [],
};
