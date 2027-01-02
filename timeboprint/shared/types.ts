export type BlockSource = 'skeleton' | 'todoist' | 'calendar' | 'manual';

export interface Block {
  id: string;
  label: string;
  startMin: number; // 0..1440, 15-min snapped
  endMin: number;   // > startMin, 15-min snapped
  color: string;
  source: BlockSource;
  sourceId?: string; // Todoist task ID, or "cal:<calendarId>:<eventId>"
  isRecurring?: boolean;
  priority?: 1 | 2 | 3 | 4; // 1 = P1 urgent .. 4 = P4 normal
  projectId?: string;
  projectName?: string;
  projectColor?: string;
  calendarId?: string;
  calendarName?: string;
  coverUrl?: string;
  lockColor?: boolean;
  completed?: boolean;
  /** Visual marker when the user isn't sure they will finish this block (e.g. partial movie). */
  tentative?: boolean;
}

export interface AllDayEvent {
  id: string;
  summary: string;
  calendarId: string;
  calendarName: string;
  color?: string;
}

export interface ReplanCutBlock {
  block: Block;
  action: 'tomorrow' | 'unschedule';
  cutAt: string;
}

export interface DayDoc {
  date: string; // YYYY-MM-DD
  startHour: number;
  endHour: number;
  title: string;
  quote: string;
  blocks: Block[];
  hiddenTodoistIds: string[];
  hiddenCalendarEventIds: string[];
  dismissedWellbeingIds?: string[];
  movies?: DayMovieItem[];
  /** Blocks moved off today's grid by wake-up replanning, shown in a dedicated sidebar section. */
  replanCutBlocks?: ReplanCutBlock[];
  /** One entry per distinct printed version (v1.0, v1.1, …); reprints of identical content are not added. */
  printHistory?: PrintRecord[];
}

export interface PrintRecord {
  at: string; // ISO timestamp
  fingerprint: string; // hash of printed content
}

export type TodoistProjectRule = 'all' | 'assigned_only' | 'excluded';
export type TodoistOpenTarget = 'desktop' | 'web';
export type AppLanguage = 'cs' | 'en';
export type AppTheme = 'light' | 'dark' | 'system';
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // 1 = Mon (Po) .. 7 = Sun (Ne)
export type TvShowMode = 'library' | 'airing';
export type TvShowStatus = 'active' | 'waiting';
export type TvTimeOfDay = 'morning' | 'afternoon' | 'evening';

export interface WatchDefaultTimes {
  morning: number;   // minutes from midnight (15-min snapped), e.g. 480 = 08:00
  afternoon: number; // e.g. 840 = 14:00
  evening: number;   // e.g. 1200 = 20:00
}

export interface TvShowConfig {
  id: string;
  tmdbId: number;
  name: string;
  nameEn?: string;
  nameCs?: string;
  originalName?: string;
  posterPath: string | null;
  runtimeMin: number;
  mode: TvShowMode;
  status?: TvShowStatus;
  weekdays: IsoWeekday[];
  airOffsetDays: number;
  preferredTimeOfDay?: TvTimeOfDay;
  weekdayTimeSlots?: Partial<Record<IsoWeekday, TvTimeOfDay[]>>;
}

export interface TmdbSearchResultDTO {
  tmdbId: number;
  name: string;
  originalName: string;
  firstAirYear: string | null;
  posterPath: string | null;
  posterUrl: string | null;
}

export interface TmdbShowDetailsDTO extends TmdbSearchResultDTO {
  nameEn?: string;
  nameCs?: string;
  runtimeMin: number;
  status: string;
  suggestedMode: TvShowMode;
}

export interface DayTvShowItem {
  showId: string;
  tmdbId: number;
  name: string;
  posterUrl: string | null;
  runtimeMin: number;
  mode: TvShowMode;
  preferredTimeOfDay?: TvTimeOfDay;
  slotCountOnDay?: number;
  episodeCode?: string;
  episodeName?: string;
  airDate?: string;
  /** Playable Jellyfin episode GUID (never seriesId) when sourced from On Air */
  playableItemId?: string;
  seriesId?: string;
  playbackPositionMs?: number;
  isExternal?: boolean;
  externalUrl?: string;
}

export interface TvDayResponse {
  date: string;
  items: DayTvShowItem[];
  warnings: string[];
}

export interface AiringWeeklyInfo {
  weekdays: IsoWeekday[];
  activeWeekdays: IsoWeekday[];
  isAiringThisWeek: boolean;
  nextWatchDate: string | null;
}

export interface TvWeeklyResponse {
  date: string;
  airingWeekdays: Record<string, IsoWeekday[]>;
  airingInfo: Record<string, AiringWeeklyInfo>;
}

export interface WellbeingSettings {
  enabled: boolean;
  maxWorkStreakMin: number;       // Max continuous work minutes before break warning (default 120)
  minBreakMin: number;            // Minimum empty gap minutes to count as a break (default 15)
  maxHungerGapMin: number;        // Max awake minutes without food (default 210 = 3.5h)
  requireAfternoonSnack: boolean; // Require food block between Lunch and Dinner
  requireEveningSnack: boolean;   // Require food block after Dinner before Sleep
  prePrintCheck: boolean;         // Show soft confirmation on Print when warnings exist
}

export interface BookConfig {
  id: string;
  title: string;
  author?: string;
  isbn?: string;
  coverUrl: string | null;
  dominantColor: string;
  palette: string[];
}

export interface BookSearchResultDTO {
  id: string;
  title: string;
  author: string;
  isbn: string | null;
  publisher: string | null;
  year: string | null;
  coverUrl: string;
  proxyCoverUrl: string;
  source: 'google' | 'openlibrary';
}

export interface MovieConfig {
  id: string;
  tmdbId: number;
  title: string;
  titleEn?: string;
  titleCs?: string;
  originalTitle?: string;
  releaseYear: string | null;
  posterPath: string | null;
  runtimeMin: number;
}

export interface DayMovieItem {
  id: string;
  tmdbId: number;
  title: string;
  posterPath: string | null;
  posterUrl?: string | null;
  runtimeMin: number;
  releaseYear?: string | null;
  onAirItemId?: string;
  playbackPositionMs?: number;
  isExternal?: boolean;
  externalUrl?: string;
}

export interface OnAirDayResponse {
  date: string;
  shows: DayTvShowItem[];
  movies: DayMovieItem[];
  warnings: string[];
}

export interface OnAirMovieItem {
  movieId: string;
  title: string;
  originalTitle?: string | null;
  releaseYear: string | null;
  runtimeMin: number;
  posterUrl: string | null;
  isPlayed: boolean;
  inWatchlist: boolean;
  scheduledDates: string[];
  dateCreatedUtc?: string | null;
}

export interface OnAirMoviesBrowseResponse {
  date: string;
  watchlist: OnAirMovieItem[];
  recentlyAdded: OnAirMovieItem[];
  scheduledToday: OnAirMovieItem[];
}

export interface TmdbMovieSearchResultDTO {
  tmdbId: number;
  title: string;
  originalTitle: string;
  releaseYear: string | null;
  posterPath: string | null;
  posterUrl: string | null;
}

export interface TmdbMovieDetailsDTO extends TmdbMovieSearchResultDTO {
  titleEn?: string;
  titleCs?: string;
  runtimeMin: number;
}

export interface Settings {
  setupCompleted?: boolean;
  language?: AppLanguage;
  theme?: AppTheme;
  tvTitleLanguage?: AppLanguage;
  tvHideHiatus?: boolean;
  tvDefaultTimes?: WatchDefaultTimes;
  wellbeing?: WellbeingSettings;
  tvShows?: TvShowConfig[];
  books?: BookConfig[];
  movieWatchlist?: MovieConfig[];
  skeleton: Block[];
  taskPalette: string[];
  defaultStartHour: number;
  defaultEndHour: number;
  defaultTitle: string;
  defaultQuote: string;
  hiddenCalendarIds: string[];
  birthdayCalendarId?: string;
  birthdayCalendarName: string;
  todoistUserId?: string;
  todoistProjectRules: Record<string, TodoistProjectRule>;
  todoistOpenTarget: TodoistOpenTarget;
  legacyExcludedProjectNames?: string[];
  legacyAssignedOnlyProjectNames?: string[];
  legacyDeselectedCalendarNames?: string[];
}

export interface SecretsStatus {
  hasTodoistToken: boolean;
  todoistUserIdDetected: string | null;
  hasGoogleCredentials: boolean;
  googleClientId: string;
  googleConnected: boolean;
  googleRedirectUri: string;
  hasTmdbKey?: boolean;
  onAirConnected?: boolean;
  onAirServerUrl?: string;
  onAirRemoteUrl?: string;
  onAirUsername?: string;
}

export interface UpdateCheckResponse {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  downloadUrl: string | null;
  fileName: string | null;
  checkedAt: string;
  error?: string;
}

export interface NormalizedTodoistTask {
  id: string;
  content: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  priority: 1 | 2 | 3 | 4; // 1 = P1 urgent .. 4 = P4 normal
  dueDate: string | null;
  dueTimeMin: number | null;
  hasTime: boolean;
  durationMin: number | null;
  isRecurring: boolean;
  dueString?: string;
  assigneeId: string | null;
}

export interface TodoistProjectDTO {
  id: string;
  name: string;
  color: string;
  isInboxProject?: boolean;
}

export interface GoogleCalendarDTO {
  id: string;
  summary: string;
  backgroundColor?: string;
  primary?: boolean;
}

export interface CalendarTimedEventDTO {
  id: string;
  calendarId: string;
  calendarName: string;
  color?: string;
  summary: string;
  startMin: number;
  endMin: number;
}

export interface UpcomingBirthday {
  name: string;
  date: string; // YYYY-MM-DD
}

export interface BirthdaySummary {
  today: string[];
  nextWeek: UpcomingBirthday[];
  thisMonth: UpcomingBirthday[];
}

export interface CalendarDayResponse {
  date: string;
  birthdays: string[];
  upcomingBirthdays?: BirthdaySummary;
  allDayEvents: AllDayEvent[];
  timedEvents: CalendarTimedEventDTO[];
  warnings: string[];
}

export interface TodoistSyncResponse {
  tasks: NormalizedTodoistTask[];
  projects: TodoistProjectDTO[];
  detectedUserId: string | null;
  warnings: string[];
}

export interface BootstrapResponse {
  settings: Settings;
  secretsStatus: SecretsStatus;
  day: DayDoc;
}

export type TvBlockTimelineStatus = 'past' | 'current' | 'upcoming';

export interface TvNowBlockDTO {
  id: string;
  label: string;
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  durationMin: number;
  color: string;
  source: BlockSource;
  sourceId?: string;
  projectName?: string;
  calendarName?: string;
  coverUrl?: string;
  priority?: 1 | 2 | 3 | 4;
  completed?: boolean;
  tentative?: boolean;
  isBreakOrMeal?: boolean;
  playUrl?: string;
  jellyfinItemId?: string;
  jellyfinServerId?: string;
  jellyfinUserId?: string;
  playbackPositionMs?: number;
  isExternal?: boolean;
  externalUrl?: string;
  elapsedSec: number;
  remainingSec: number;
  totalSec: number;
  progress: number;
}

export interface TvNextBlockDTO {
  id: string;
  label: string;
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  durationMin: number;
  color: string;
  source: BlockSource;
  sourceId?: string;
  projectName?: string;
  calendarName?: string;
  coverUrl?: string;
  priority?: 1 | 2 | 3 | 4;
  completed?: boolean;
  tentative?: boolean;
  isBreakOrMeal?: boolean;
  playUrl?: string;
  jellyfinItemId?: string;
  jellyfinServerId?: string;
  jellyfinUserId?: string;
  playbackPositionMs?: number;
  isExternal?: boolean;
  externalUrl?: string;
  startsInSec: number;
}

export interface TvTimelineBlockDTO {
  id: string;
  label: string;
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  durationMin: number;
  color: string;
  source: BlockSource;
  sourceId?: string;
  projectName?: string;
  calendarName?: string;
  coverUrl?: string;
  priority?: 1 | 2 | 3 | 4;
  completed?: boolean;
  tentative?: boolean;
  isBreakOrMeal?: boolean;
  playUrl?: string;
  jellyfinItemId?: string;
  status: TvBlockTimelineStatus;
}

export interface TvMediaItemDTO {
  id: string;
  kind: 'book' | 'tv' | 'movie';
  title: string;
  coverUrl: string;
}

export interface TvBirthdaysDTO {
  today: string[];
  tomorrow: string[];
}

export interface TvNowResponse {
  date: string;
  title: string;
  quote: string;
  language: AppLanguage;
  serverTimeIso: string;
  nowSecOfDay: number;
  nowMin: number;
  currentBlock: TvNowBlockDTO | null;
  concurrentBlocks: TvNowBlockDTO[];
  nextBlock: TvNextBlockDTO | null;
  nextConcurrent: TvNextBlockDTO[];
  upcomingBlocks: TvNextBlockDTO[];
  allBlocks: TvTimelineBlockDTO[];
  todayMedia: TvMediaItemDTO[];
  birthdays: TvBirthdaysDTO;
  elapsedSec: number;
  remainingSec: number;
  totalSec: number;
  progress: number;
  startsInSec: number | null;
}

export interface NetworkInfoResponse {
  port: number;
  hostname: string;
  lanAccessEnabled: boolean;
  lanIps: string[];
  lanUrls: string[];
  tailscaleIp: string | null;
  tailscaleUrl: string | null;
  discoveryPort: number;
}
