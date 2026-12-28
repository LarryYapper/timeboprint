import { nanoid } from 'nanoid';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getShowTimeSlotsForWeekday,
  normalizeTvTimeSlots,
  resolveShowTitle,
} from '../../shared/date.ts';
import type {
  AiringWeeklyInfo,
  AppLanguage,
  IsoWeekday,
  TmdbSearchResultDTO,
  TvShowConfig,
  TvShowMode,
  TvTimeOfDay,
} from '../../shared/types.ts';
import { api } from '../api/client';
import { formatWeekdayDDMM, useT, WEEKDAY_HEADERS } from '../i18n';
import { usePlanner } from '../store/usePlanner';

const ALL_WEEKDAYS: readonly IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];
const OFFSET_OPTIONS = [0, 1, 2, 3] as const;
const TIME_OF_DAY_OPTIONS: readonly TvTimeOfDay[] = ['morning', 'afternoon', 'evening'];
const EMPTY_TV_SHOWS: TvShowConfig[] = [];
const SLOT_BUDGET_MIN: Record<TvTimeOfDay, number> = {
  morning: 45,
  afternoon: 60,
  evening: 90,
};

function formatCompactMin(min: number): string {
  const rounded = Math.max(0, Math.round(min));
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

type DragPayload =
  | { kind: 'search'; item: TmdbSearchResultDTO }
  | {
      kind: 'existing';
      showId: string;
      fromDay: IsoWeekday | 'airing' | 'unassigned';
      fromTod?: TvTimeOfDay;
      sourceWeekday?: IsoWeekday;
      copy?: boolean;
    };

function buildSlotsMap(
  show: TvShowConfig,
  extraDays: readonly IsoWeekday[] = [],
): Map<IsoWeekday, TvTimeOfDay[]> {
  const map = new Map<IsoWeekday, TvTimeOfDay[]>();
  if (show.weekdayTimeSlots) {
    for (const [k, val] of Object.entries(show.weekdayTimeSlots)) {
      const wd = Number(k) as IsoWeekday;
      if (Number.isInteger(wd) && wd >= 1 && wd <= 7 && Array.isArray(val) && val.length > 0) {
        map.set(wd, normalizeTvTimeSlots(val, show.preferredTimeOfDay ?? 'evening'));
      }
    }
  }
  for (const d of [...show.weekdays, ...extraDays]) {
    if (!map.has(d)) {
      map.set(d, getShowTimeSlotsForWeekday(show, d));
    }
  }
  return map;
}

function slotsMapToObject(
  map: Map<IsoWeekday, TvTimeOfDay[]>,
): Partial<Record<IsoWeekday, TvTimeOfDay[]>> | undefined {
  const out: Partial<Record<IsoWeekday, TvTimeOfDay[]>> = {};
  for (const wd of ALL_WEEKDAYS) {
    const arr = map.get(wd);
    if (arr && arr.length > 0) {
      out[wd] = normalizeTvTimeSlots(arr);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

type CellDropTarget = `${IsoWeekday}:${TvTimeOfDay}` | 'airing' | null;

function todLabel(
  tod: TvTimeOfDay | undefined,
  t: { tvTimeMorning: string; tvTimeAfternoon: string; tvTimeEvening: string },
): string {
  if (tod === 'morning') return t.tvTimeMorning;
  if (tod === 'afternoon') return t.tvTimeAfternoon;
  return t.tvTimeEvening;
}

export function TvShowsDialog({ onClose }: { onClose: () => void }) {
  const { lang, t } = useT();
  const docDate = usePlanner((s) => s.doc?.date ?? '2026-06-03');
  const tvShows = usePlanner((s) => s.settings.tvShows ?? EMPTY_TV_SHOWS);
  const tvTitleLang: AppLanguage = usePlanner((s) =>
    s.settings.tvTitleLanguage === 'cs' ? 'cs' : 'en',
  );
  const hideHiatus = usePlanner((s) => Boolean(s.settings.tvHideHiatus));
  const hasTmdbKey = usePlanner((s) => Boolean(s.secretsStatus.hasTmdbKey));
  const updateSettings = usePlanner((s) => s.updateSettings);
  const saveSecrets = usePlanner((s) => s.saveSecrets);

  const [viewMode, setViewMode] = useState<'weekly' | 'list' | 'waiting'>('weekly');
  const [newlyAddedIds, setNewlyAddedIds] = useState<string[]>([]);
  const [selectedShowId, setSelectedShowId] = useState<string | null>(null);
  const [selectedWeekday, setSelectedWeekday] = useState<IsoWeekday | null>(null);
  const [hoveredShowId, setHoveredShowId] = useState<string | null>(null);
  const [airingWeekdays, setAiringWeekdays] = useState<Record<string, IsoWeekday[]>>({});
  const [airingInfo, setAiringInfo] = useState<Record<string, AiringWeeklyInfo>>({});

  const dragPayloadRef = useRef<DragPayload | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropTarget, setDropTarget] = useState<CellDropTarget>(null);

  const [tmdbKeyInput, setTmdbKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<TmdbSearchResultDTO[]>([]);
  const [addingTmdbId, setAddingTmdbId] = useState<number | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const airingScheduleSig = useMemo(
    () =>
      tvShows
        .filter((s) => s.mode === 'airing' || s.status === 'waiting')
        .map((s) => `${s.id}:${s.tmdbId}:${s.status ?? 'active'}:${s.airOffsetDays}:${s.weekdays.join(',')}`)
        .join('|'),
    [tvShows],
  );

  useEffect(() => {
    if (!hasTmdbKey || !airingScheduleSig) return;
    let cancelled = false;
    void api
      .getTvWeeklySchedule(docDate)
      .then((res) => {
        if (!cancelled) {
          setAiringWeekdays(res.airingWeekdays ?? {});
          setAiringInfo(res.airingInfo ?? {});
        }
      })
      .catch(() => {
        // Non-fatal: airing shows fall back to the bottom on-release strip
      });
    return () => {
      cancelled = true;
    };
  }, [hasTmdbKey, airingScheduleSig, docDate]);

  useEffect(() => {
    const q = query.trim();
    if (!hasTmdbKey || q.length < 2) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      void api
        .searchTmdb(q, tvTitleLang)
        .then((res) => {
          if (!cancelled) {
            setResults(res.results);
            setSearching(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setSearchError(err instanceof Error ? err.message : 'TMDB search failed.');
            setSearching(false);
          }
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, hasTmdbKey, tvTitleLang]);

  const trimmedQuery = query.trim();
  const activeResults = hasTmdbKey && trimmedQuery.length >= 2 ? results : [];
  const activeSearching = hasTmdbKey && trimmedQuery.length >= 2 && searching;
  const activeSearchError = hasTmdbKey && trimmedQuery.length >= 2 ? searchError : null;

  const newOrderMap = useMemo(
    () => new Map(newlyAddedIds.map((id, idx) => [id, idx])),
    [newlyAddedIds],
  );

  const compareLocale = tvTitleLang === 'cs' ? 'cs' : 'en';

  const activeShows = useMemo(
    () => tvShows.filter((s) => s.status !== 'waiting'),
    [tvShows],
  );

  const waitingShows = useMemo(() => {
    const list = tvShows.filter((s) => s.status === 'waiting');
    return [...list].sort((a, b) => {
      const ia = airingInfo[a.id];
      const ib = airingInfo[b.id];
      const rank = (info?: AiringWeeklyInfo) =>
        info?.isAiringThisWeek ? 0 : info?.nextWatchDate ? 1 : 2;
      const diff = rank(ia) - rank(ib);
      if (diff !== 0) return diff;
      if (ia?.nextWatchDate && ib?.nextWatchDate && ia.nextWatchDate !== ib.nextWatchDate) {
        return ia.nextWatchDate.localeCompare(ib.nextWatchDate);
      }
      return resolveShowTitle(a, tvTitleLang).localeCompare(
        resolveShowTitle(b, tvTitleLang),
        compareLocale,
        { sensitivity: 'base' },
      );
    });
  }, [tvShows, airingInfo, tvTitleLang, compareLocale]);

  const waitingReadyCount = useMemo(
    () => waitingShows.filter((s) => airingInfo[s.id]?.isAiringThisWeek).length,
    [waitingShows, airingInfo],
  );

  const sortedShows = useMemo(() => {
    const newList = activeShows
      .filter((s) => newOrderMap.has(s.id))
      .sort((a, b) => newOrderMap.get(a.id)! - newOrderMap.get(b.id)!);
    const alphaList = activeShows
      .filter((s) => !newOrderMap.has(s.id))
      .sort((a, b) =>
        resolveShowTitle(a, tvTitleLang).localeCompare(
          resolveShowTitle(b, tvTitleLang),
          compareLocale,
          { sensitivity: 'base' },
        ),
      );
    return [...newList, ...alphaList];
  }, [activeShows, newOrderMap, tvTitleLang, compareLocale]);

  const selectedShow = useMemo(
    () => (selectedShowId ? activeShows.find((s) => s.id === selectedShowId) ?? null : null),
    [activeShows, selectedShowId],
  );

  async function handleSaveTmdbKey() {
    if (!tmdbKeyInput.trim()) return;
    setSavingKey(true);
    setKeyStatus(null);
    await saveSecrets({ tmdbApiKey: tmdbKeyInput });
    setTmdbKeyInput('');
    setSavingKey(false);
    setKeyStatus(t.tmdbKeySavedMsg);
  }

  async function handleChangeTitleLanguage(nextLang: AppLanguage) {
    if (nextLang === tvTitleLang) return;
    await updateSettings({ tvTitleLanguage: nextLang });

    if (!hasTmdbKey) return;
    const missing = tvShows.filter((s) => !s.nameEn || !s.nameCs);
    if (missing.length === 0) return;

    const settled = await Promise.allSettled(
      missing.map(async (s) => {
        const { show } = await api.getTmdbShowDetails(s.tmdbId, nextLang);
        return { id: s.id, show };
      }),
    );
    const updates = new Map<string, { nameEn?: string; nameCs?: string }>();
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        updates.set(r.value.id, {
          nameEn: r.value.show.nameEn,
          nameCs: r.value.show.nameCs,
        });
      }
    }
    if (updates.size === 0) return;
    const current = usePlanner.getState().settings.tvShows ?? [];
    await updateSettings({
      tvShows: current.map((s) => {
        const u = updates.get(s.id);
        if (!u) return s;
        return {
          ...s,
          ...(u.nameEn ? { nameEn: u.nameEn } : {}),
          ...(u.nameCs ? { nameCs: u.nameCs } : {}),
        };
      }),
    });
  }

  function patchShow(id: string, patch: Partial<TvShowConfig>) {
    const current = usePlanner.getState().settings.tvShows ?? [];
    void updateSettings({
      tvShows: current.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  }

  function setShowWaiting(id: string, waiting: boolean) {
    if (waiting) {
      setSelectedShowId((prev) => {
        if (prev === id) {
          setSelectedWeekday(null);
          return null;
        }
        return prev;
      });
    }
    const current = usePlanner.getState().settings.tvShows ?? [];
    void updateSettings({
      tvShows: current.map((s) => {
        if (s.id !== id) return s;
        if (waiting) return { ...s, status: 'waiting' as const };
        const rest = { ...s };
        delete rest.status;
        return rest;
      }),
    });
  }

  function removeShow(id: string) {
    setNewlyAddedIds((prev) => prev.filter((x) => x !== id));
    setSelectedShowId((prev) => {
      if (prev === id) {
        setSelectedWeekday(null);
        return null;
      }
      return prev;
    });
    const current = usePlanner.getState().settings.tvShows ?? [];
    void updateSettings({
      tvShows: current.filter((s) => s.id !== id),
    });
  }

  function toggleWeekday(show: TvShowConfig, wd: IsoWeekday) {
    const exists = show.weekdays.includes(wd);
    const next = exists
      ? show.weekdays.filter((d) => d !== wd)
      : [...show.weekdays, wd].sort((a, b) => a - b);
    const slotsMap = buildSlotsMap(show);
    if (exists) {
      slotsMap.delete(wd);
    } else if (!slotsMap.has(wd)) {
      slotsMap.set(wd, [show.preferredTimeOfDay ?? 'evening']);
    }
    patchShow(show.id, {
      weekdays: next,
      weekdayTimeSlots: slotsMapToObject(slotsMap),
    });
  }

  function removeSlotFromWeekday(show: TvShowConfig, wd: IsoWeekday, tod: TvTimeOfDay) {
    const slotsMap = buildSlotsMap(show, [wd]);
    const current = slotsMap.get(wd) ?? getShowTimeSlotsForWeekday(show, wd);
    const remaining = current.filter((t0) => t0 !== tod);
    let nextWeekdays = show.weekdays;
    if (remaining.length > 0) {
      slotsMap.set(wd, remaining);
    } else {
      slotsMap.delete(wd);
      nextWeekdays = show.weekdays.filter((d) => d !== wd);
    }
    patchShow(show.id, {
      weekdays: nextWeekdays,
      weekdayTimeSlots: slotsMapToObject(slotsMap),
    });
  }

  function switchMode(show: TvShowConfig, mode: TvShowMode) {
    if (show.mode === mode) return;
    patchShow(show.id, {
      mode,
      weekdays: mode === 'airing' ? [] : show.weekdays,
    });
  }

  async function addOrAssignSearchResult(
    item: TmdbSearchResultDTO,
    target?: { day: IsoWeekday; tod: TvTimeOfDay } | 'airing',
  ) {
    const current = usePlanner.getState().settings.tvShows ?? [];
    const existing = current.find((s) => s.tmdbId === item.tmdbId);
    if (existing) {
      if (target === 'airing') {
        patchShow(existing.id, { mode: 'airing', weekdays: [], status: undefined });
      } else if (target && typeof target === 'object') {
        const nextWeekdays = existing.weekdays.includes(target.day)
          ? existing.weekdays
          : [...existing.weekdays, target.day].sort((a, b) => a - b);
        const slotsMap = buildSlotsMap(existing);
        const existingDaySlots = slotsMap.get(target.day) ?? [];
        slotsMap.set(target.day, normalizeTvTimeSlots([...existingDaySlots, target.tod]));
        patchShow(existing.id, {
          status: undefined,
          weekdays: nextWeekdays,
          preferredTimeOfDay: target.tod,
          weekdayTimeSlots: slotsMapToObject(slotsMap),
        });
        setSelectedWeekday(target.day);
      } else if (existing.status === 'waiting') {
        patchShow(existing.id, { status: undefined });
      }
      setSelectedShowId(existing.id);
      setQuery('');
      setResults([]);
      return;
    }

    setAddingTmdbId(item.tmdbId);
    let runtimeMin = 45;
    let suggestedMode: TvShowMode = 'library';
    let nameEn: string | undefined = item.originalName || item.name;
    let nameCs: string | undefined;
    let resolvedName = item.name;
    try {
      const { show } = await api.getTmdbShowDetails(item.tmdbId, tvTitleLang);
      runtimeMin = show.runtimeMin || 45;
      suggestedMode = show.suggestedMode;
      nameEn = show.nameEn || nameEn;
      nameCs = show.nameCs;
      resolvedName = resolveShowTitle(
        { name: show.name, originalName: show.originalName, nameEn, nameCs },
        tvTitleLang,
      );
    } catch {
      // Fallback to search metadata if details request fails
    } finally {
      setAddingTmdbId(null);
    }

    const mode: TvShowMode = target === 'airing' ? 'airing' : suggestedMode;
    const weekdays: IsoWeekday[] =
      target && typeof target === 'object' ? [target.day] : [];
    const preferredTimeOfDay: TvTimeOfDay =
      target && typeof target === 'object' ? target.tod : 'evening';

    const nextShow: TvShowConfig = {
      id: nanoid(8),
      tmdbId: item.tmdbId,
      name: resolvedName,
      ...(nameEn ? { nameEn } : {}),
      ...(nameCs ? { nameCs } : {}),
      ...(item.originalName && item.originalName !== resolvedName
        ? { originalName: item.originalName }
        : {}),
      posterPath: item.posterPath,
      runtimeMin,
      mode,
      weekdays,
      airOffsetDays: 1,
      preferredTimeOfDay,
      ...(target && typeof target === 'object'
        ? { weekdayTimeSlots: { [target.day]: [target.tod] } }
        : {}),
    };
    const latest = usePlanner.getState().settings.tvShows ?? [];
    setNewlyAddedIds((prev) => [nextShow.id, ...prev]);
    setSelectedShowId(nextShow.id);
    setSelectedWeekday(target && typeof target === 'object' ? target.day : null);
    await updateSettings({ tvShows: [nextShow, ...latest] });
    setQuery('');
    setResults([]);
  }

  function startDrag(e: React.DragEvent, payload: DragPayload) {
    dragPayloadRef.current = payload;
    setIsDragging(true);
    try {
      e.dataTransfer.setData('application/json', JSON.stringify(payload));
      e.dataTransfer.effectAllowed = 'copyMove';
    } catch {
      // jsdom or restricted DataTransfer fallback uses dragPayloadRef
    }
  }

  function endDrag() {
    dragPayloadRef.current = null;
    setIsDragging(false);
    setDropTarget(null);
  }

  function readDragPayload(e: React.DragEvent): DragPayload | null {
    try {
      const raw = e.dataTransfer?.getData?.('application/json');
      if (raw) return JSON.parse(raw) as DragPayload;
    } catch {
      // fall back to ref
    }
    return dragPayloadRef.current;
  }

  function handleDropOnCell(e: React.DragEvent, targetDay: IsoWeekday, targetTod: TvTimeOfDay) {
    e.preventDefault();
    const payload = readDragPayload(e);
    const copyMode = Boolean(payload?.kind === 'existing' && payload.copy) || e.altKey || e.ctrlKey;
    endDrag();
    if (!payload) return;

    if (payload.kind === 'search') {
      void addOrAssignSearchResult(payload.item, { day: targetDay, tod: targetTod });
      return;
    }

    const current = usePlanner.getState().settings.tvShows ?? [];
    const show = current.find((s) => s.id === payload.showId);
    if (!show) return;

    // Auto-airing show dropped within the same weekday updates/adds time-of-day only for that weekday
    if (payload.fromDay === 'airing' && payload.sourceWeekday === targetDay) {
      const slotsMap = buildSlotsMap(show, [targetDay]);
      const curDaySlots = slotsMap.get(targetDay) ?? getShowTimeSlotsForWeekday(show, targetDay);
      const nextDaySlots = copyMode
        ? normalizeTvTimeSlots([...curDaySlots, targetTod])
        : normalizeTvTimeSlots([
            ...curDaySlots.filter((t0) => t0 !== payload.fromTod),
            targetTod,
          ]);
      slotsMap.set(targetDay, nextDaySlots);
      patchShow(show.id, {
        weekdayTimeSlots: slotsMapToObject(slotsMap),
        preferredTimeOfDay: targetTod,
      });
      if (selectedShowId === show.id) setSelectedWeekday(targetDay);
      return;
    }

    const slotsMap = buildSlotsMap(show);
    const nextWeekdays = new Set<IsoWeekday>(show.weekdays);

    if (!copyMode && typeof payload.fromDay === 'number') {
      const fromSlots =
        slotsMap.get(payload.fromDay) ?? getShowTimeSlotsForWeekday(show, payload.fromDay);
      const remaining = payload.fromTod
        ? fromSlots.filter((t0) => t0 !== payload.fromTod)
        : [];
      if (remaining.length > 0) {
        slotsMap.set(payload.fromDay, remaining);
      } else {
        slotsMap.delete(payload.fromDay);
        if (payload.fromDay !== targetDay) {
          nextWeekdays.delete(payload.fromDay);
        }
      }
    }

    nextWeekdays.add(targetDay);
    const prevTargetSlots = slotsMap.get(targetDay) ?? [];
    slotsMap.set(targetDay, normalizeTvTimeSlots([...prevTargetSlots, targetTod]));

    // Prune days no longer in active weekdays
    for (const wd of [...slotsMap.keys()]) {
      if (!nextWeekdays.has(wd)) slotsMap.delete(wd);
    }

    patchShow(show.id, {
      weekdays: [...nextWeekdays].sort((a, b) => a - b),
      weekdayTimeSlots: slotsMapToObject(slotsMap),
      preferredTimeOfDay: targetTod,
    });
    if (selectedShowId === show.id) setSelectedWeekday(targetDay);
  }

  function handleDropOnAiring(e: React.DragEvent) {
    e.preventDefault();
    const payload = readDragPayload(e);
    endDrag();
    if (!payload) return;

    if (payload.kind === 'search') {
      void addOrAssignSearchResult(payload.item, 'airing');
      return;
    }
    patchShow(payload.showId, { mode: 'airing', weekdays: [] });
  }

  const dayNames = WEEKDAY_HEADERS[lang];

  function isShowOnHiatus(show: TvShowConfig, wd?: IsoWeekday): boolean {
    if (show.mode !== 'airing') return false;
    const info = airingInfo[show.id];
    if (!info) return false;
    if (wd != null && show.weekdays.length === 0) {
      return !info.activeWeekdays.includes(wd);
    }
    return !info.isAiringThisWeek;
  }

  function tileTooltip(show: TvShowConfig, wd?: IsoWeekday): string {
    const title = resolveShowTitle(show, tvTitleLang);
    const info = airingInfo[show.id];
    if (show.mode === 'airing' && isShowOnHiatus(show, wd)) {
      const hiatusNote = info?.nextWatchDate
        ? t.tvHiatusNext(formatWeekdayDDMM(info.nextWatchDate, lang))
        : t.tvHiatusThisWeek;
      return `${title} · ${hiatusNote}`;
    }
    if (show.mode === 'airing') {
      return `${title} · ${t.tvModeAiring} (${t.tvOffsetDay(show.airOffsetDays)})`;
    }
    return `${title} · ${show.runtimeMin} ${t.tvRuntimeShort}`;
  }

  const matrixRows = useMemo(() => {
    const checkHiatus = (show: TvShowConfig, wd: IsoWeekday): boolean => {
      if (show.mode !== 'airing') return false;
      const info = airingInfo[show.id];
      if (!info) return false;
      if (show.weekdays.length === 0) return !info.activeWeekdays.includes(wd);
      return !info.isAiringThisWeek;
    };

    return ALL_WEEKDAYS.map((wd) => {
      const byTod: Record<TvTimeOfDay, Array<{ show: TvShowConfig; isAutoAiring: boolean }>> = {
        morning: [],
        afternoon: [],
        evening: [],
      };
      for (const s of activeShows) {
        if (hideHiatus && checkHiatus(s, wd)) continue;
        const isManualDay = s.weekdays.includes(wd);
        const isAutoAiring =
          !isManualDay
          && s.mode === 'airing'
          && s.weekdays.length === 0
          && (airingWeekdays[s.id] ?? []).includes(wd);
        if (!isManualDay && !isAutoAiring) continue;

        for (const tod of getShowTimeSlotsForWeekday(s, wd)) {
          byTod[tod].push({ show: s, isAutoAiring });
        }
      }
      for (const tod of TIME_OF_DAY_OPTIONS) {
        byTod[tod].sort((a, b) =>
          resolveShowTitle(a.show, tvTitleLang).localeCompare(
            resolveShowTitle(b.show, tvTitleLang),
            compareLocale,
            { sensitivity: 'base' },
          ),
        );
      }
      return { wd, dayLabel: dayNames[wd - 1], byTod };
    });
  }, [activeShows, airingWeekdays, airingInfo, hideHiatus, dayNames, tvTitleLang, compareLocale]);

  const airingFallbackShows = useMemo(
    () =>
      activeShows
        .filter((s) => {
          if (s.mode !== 'airing' || s.weekdays.length !== 0) return false;
          if ((airingWeekdays[s.id] ?? []).length !== 0) return false;
          if (hideHiatus && airingInfo[s.id] && !airingInfo[s.id].isAiringThisWeek) return false;
          return true;
        })
        .sort((a, b) =>
          resolveShowTitle(a, tvTitleLang).localeCompare(
            resolveShowTitle(b, tvTitleLang),
            compareLocale,
            { sensitivity: 'base' },
          ),
        ),
    [activeShows, airingWeekdays, airingInfo, hideHiatus, tvTitleLang, compareLocale],
  );

  const unassignedLibraryShows = useMemo(
    () =>
      activeShows
        .filter((s) => s.mode === 'library' && s.weekdays.length === 0)
        .sort((a, b) =>
          resolveShowTitle(a, tvTitleLang).localeCompare(
            resolveShowTitle(b, tvTitleLang),
            compareLocale,
            { sensitivity: 'base' },
          ),
        ),
    [activeShows, tvTitleLang, compareLocale],
  );

  function renderPosterTile(
    show: TvShowConfig,
    opts: {
      fromDay: IsoWeekday | 'airing' | 'unassigned';
      wd?: IsoWeekday;
      tod?: TvTimeOfDay;
      dayLabel?: string;
      isAutoAiring?: boolean;
    },
  ) {
    const title = resolveShowTitle(show, tvTitleLang);
    const isSelected = selectedShowId === show.id;
    const isHovered = hoveredShowId === show.id;
    const isAiring = show.mode === 'airing';
    const isHiatus = isShowOnHiatus(show, opts.wd);
    const tip = tileTooltip(show, opts.wd);
    const tileKey = `${show.id}:${opts.wd ?? opts.fromDay}:${opts.tod ?? 'default'}`;

    return (
      <div
        key={tileKey}
        draggable
        className={`tv-tile${isAiring ? (isHiatus ? ' tv-tile--hiatus' : ' tv-tile--airing') : ''}${isSelected ? ' is-selected' : ''}${isHovered ? ' is-hovered' : ''}`}
        title={tip}
        onMouseEnter={() => setHoveredShowId(show.id)}
        onMouseLeave={() => setHoveredShowId((cur) => (cur === show.id ? null : cur))}
        onDragStart={(e) =>
          startDrag(e, {
            kind: 'existing',
            showId: show.id,
            fromDay: opts.fromDay,
            fromTod: opts.tod,
            sourceWeekday: opts.wd,
          })
        }
        onDragEnd={endDrag}
      >
        <button
          type="button"
          className="tv-tile__btn"
          aria-label={tip}
          onClick={() => {
            if (selectedShowId === show.id && selectedWeekday === (opts.wd ?? null)) {
              setSelectedShowId(null);
              setSelectedWeekday(null);
            } else {
              setSelectedShowId(show.id);
              setSelectedWeekday(opts.wd ?? null);
            }
          }}
        >
          {show.posterPath ? (
            <img
              className="tv-tile__img"
              src={`/api/tmdb/poster?path=${encodeURIComponent(show.posterPath)}`}
              alt={title}
              draggable={false}
            />
          ) : (
            <span className="tv-tile__fallback">{title.slice(0, 2).toUpperCase()}</span>
          )}
        </button>

        {isAiring && !isHiatus && (
          <span className="tv-tile__badge tv-tile__badge--live" aria-hidden="true" />
        )}
        {isAiring && isHiatus && (
          <span className="tv-tile__badge tv-tile__badge--hiatus" aria-hidden="true">⏸</span>
        )}

        {!opts.isAutoAiring && opts.wd && opts.tod && opts.dayLabel && (
          <>
            <button
              type="button"
              className="tv-tile__rm"
              aria-label={t.tvWeeklyRemoveFromDayAria(title, opts.dayLabel)}
              onClick={(e) => {
                e.stopPropagation();
                removeSlotFromWeekday(show, opts.wd!, opts.tod!);
              }}
            >
              ×
            </button>
            <span
              draggable
              className="tv-tile__dup"
              role="button"
              tabIndex={-1}
              title={t.tvDuplicateDragHint}
              aria-label={t.tvDuplicateDragAria(title)}
              onClick={(e) => e.stopPropagation()}
              onDragStart={(e) => {
                e.stopPropagation();
                startDrag(e, {
                  kind: 'existing',
                  showId: show.id,
                  fromDay: opts.fromDay,
                  fromTod: opts.tod,
                  sourceWeekday: opts.wd,
                  copy: true,
                });
              }}
              onDragEnd={(e) => {
                e.stopPropagation();
                endDrag();
              }}
            >
              +
            </span>
          </>
        )}
      </div>
    );
  }

  function toggleTimeOfDayForWeekday(show: TvShowConfig, wd: IsoWeekday, opt: TvTimeOfDay) {
    const currentSlots = getShowTimeSlotsForWeekday(show, wd);
    const exists = currentSlots.includes(opt);
    if (exists && currentSlots.length <= 1) return;
    const nextSlots = exists
      ? currentSlots.filter((t0) => t0 !== opt)
      : normalizeTvTimeSlots([...currentSlots, opt]);
    const slotsMap = buildSlotsMap(show, [wd]);
    slotsMap.set(wd, nextSlots);
    patchShow(show.id, {
      weekdayTimeSlots: slotsMapToObject(slotsMap),
      preferredTimeOfDay: nextSlots[0],
    });
  }

  function renderSideInspector(show: TvShowConfig) {
    const displayTitle = resolveShowTitle(show, tvTitleLang);
    const isNew = newOrderMap.has(show.id);
    const info = airingInfo[show.id];
    const hiatus = isShowOnHiatus(show);
    const sortedDays = [...show.weekdays].sort((a, b) => a - b);
    const totalSlots = sortedDays.reduce(
      (acc, wd) => acc + getShowTimeSlotsForWeekday(show, wd).length,
      0,
    );
    const totalMin = totalSlots * show.runtimeMin;
    const summaryText =
      sortedDays.length > 0
        ? `${totalSlots}× · ${totalMin} ${t.tvRuntimeShort}`
        : `${show.runtimeMin} ${t.tvRuntimeShort}`;

    return (
      <div key={show.id} className="tv-side-inspector">
        <div className="tv-insp__head">
          <div
            draggable
            className="tv-insp__poster-drag"
            title={t.tvDuplicateDragHint}
            aria-label={t.tvDuplicateDragAria(displayTitle)}
            onDragStart={(e) =>
              startDrag(e, {
                kind: 'existing',
                showId: show.id,
                fromDay: 'unassigned',
                copy: true,
              })
            }
            onDragEnd={endDrag}
          >
            {show.posterPath ? (
              <img
                className="tv-insp__poster"
                src={`/api/tmdb/poster?path=${encodeURIComponent(show.posterPath)}`}
                alt=""
                draggable={false}
              />
            ) : (
              <div className="tv-insp__poster tv-insp__poster--empty">TV</div>
            )}
            <span className="tv-insp__poster-plus" aria-hidden="true">+</span>
          </div>

          <div className="tv-insp__title-wrap">
            <div className="tv-manage-item__title-row">
              <span className="tv-insp__title">{displayTitle}</span>
              {isNew && <span className="tv-new-badge">{t.tvNewBadge}</span>}
              {show.mode === 'airing' && hiatus && (
                <span className="tv-hiatus-pill">
                  {info?.nextWatchDate
                    ? t.tvHiatusNext(formatWeekdayDDMM(info.nextWatchDate, lang))
                    : t.tvHiatusThisWeek}
                </span>
              )}
            </div>
            <div className="tv-insp__meta">{summaryText}</div>
          </div>

          <button
            type="button"
            className="btn btn--icon btn--ghost btn--sm tv-insp__close"
            title={t.tvCloseEditor}
            aria-label={t.tvCloseEditor}
            onClick={() => {
              setSelectedShowId(null);
              setSelectedWeekday(null);
            }}
          >
            ✕
          </button>
        </div>

        <div className="tv-insp__section">
          <div className="tv-insp__row">
            <div className="seg" role="group" aria-label={`${displayTitle} mode`}>
              <button
                type="button"
                className={`seg__btn btn--sm${show.mode === 'library' ? ' is-on' : ''}`}
                aria-pressed={show.mode === 'library'}
                onClick={() => switchMode(show, 'library')}
              >
                {t.tvModeLibrary}
              </button>
              <button
                type="button"
                className={`seg__btn btn--sm${show.mode === 'airing' ? ' is-on' : ''}`}
                aria-pressed={show.mode === 'airing'}
                onClick={() => switchMode(show, 'airing')}
              >
                {t.tvModeAiring}
              </button>
            </div>

            <label className="tv-runtime">
              <input
                className="input tv-runtime__input"
                type="number"
                min={10}
                max={240}
                step={5}
                aria-label={`${displayTitle} ${t.tvRuntimeShort}`}
                value={show.runtimeMin}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 10) {
                    patchShow(show.id, { runtimeMin: Math.min(240, Math.round(v)) });
                  }
                }}
              />
              <span>{t.tvRuntimeShort}</span>
            </label>
          </div>

          {show.mode === 'airing' && (
            <div className="tv-insp__row">
              <div className="seg">
                {OFFSET_OPTIONS.map((off) => (
                  <button
                    key={off}
                    type="button"
                    className={`seg__btn btn--sm${show.airOffsetDays === off ? ' is-on' : ''}`}
                    aria-pressed={show.airOffsetDays === off}
                    onClick={() => patchShow(show.id, { airOffsetDays: off })}
                  >
                    {t.tvOffsetDay(off)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`tv-wd-btn tv-wd-btn--wide${show.weekdays.length === 0 ? ' is-on' : ''}`}
                aria-pressed={show.weekdays.length === 0}
                onClick={() => patchShow(show.id, { weekdays: [] })}
              >
                {t.tvAiringImmediate}
              </button>
            </div>
          )}
        </div>

        <div className="tv-insp__section tv-insp__section--quiet tv-insp__slots">
          <div className="tv-insp__label">{t.tvInspectorTimeOfDay}</div>
          {sortedDays.length > 0 ? (
            sortedDays.map((wd) => {
              const daySlots = getShowTimeSlotsForWeekday(show, wd);
              const dayLabel = dayNames[wd - 1];
              const isFocused = wd === selectedWeekday;
              return (
                <div
                  key={wd}
                  className={`tv-insp__slot-row${isFocused ? ' is-focused' : ''}`}
                  data-inspector-weekday={wd}
                >
                  <span
                    className={`tv-inspector-day-pill${isFocused ? ' is-focused' : ''}`}
                  >
                    {dayLabel}
                  </span>
                  <div
                    className="seg tv-insp__slot-seg"
                    role="group"
                    aria-label={`${displayTitle} ${dayLabel} time of day`}
                  >
                    {TIME_OF_DAY_OPTIONS.map((opt) => {
                      const on = daySlots.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          className={`seg__btn btn--sm${on ? ' is-on' : ''}`}
                          aria-pressed={on}
                          onClick={() => toggleTimeOfDayForWeekday(show, wd, opt)}
                        >
                          {todLabel(opt, t)}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="tv-insp__slot-rm"
                    aria-label={t.tvWeeklyRemoveFromDayAria(displayTitle, dayLabel)}
                    onClick={() => toggleWeekday(show, wd)}
                  >
                    ×
                  </button>
                </div>
              );
            })
          ) : (
            <div className="tv-insp__slot-row tv-insp__slot-row--default">
              <span className="tv-inspector-day-pill">{t.tvInspectorDefaultSlot}</span>
              <div
                className="seg tv-insp__slot-seg"
                role="group"
                aria-label={`${displayTitle} time of day`}
              >
                {TIME_OF_DAY_OPTIONS.map((opt) => {
                  const on = (show.preferredTimeOfDay ?? 'evening') === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      className={`seg__btn btn--sm${on ? ' is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => patchShow(show.id, { preferredTimeOfDay: opt })}
                    >
                      {todLabel(opt, t)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="tv-insp__section tv-insp__section--quiet">
          <div className="tv-insp__label">{t.tvInspectorDays}</div>
          <div className="tv-insp__wd-grid">
            {ALL_WEEKDAYS.map((wd) => {
              const on = show.weekdays.includes(wd);
              return (
                <button
                  key={wd}
                  type="button"
                  className={`tv-wd-btn tv-insp__wd-btn${on ? ' is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggleWeekday(show, wd)}
                >
                  {dayNames[wd - 1]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="tv-side-inspector__foot">
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setShowWaiting(show.id, true)}
          >
            {t.tvMarkWaitingBtn}
          </button>
          <button
            type="button"
            className="btn btn--danger btn--sm"
            aria-label={t.tvRemoveShowAria(displayTitle)}
            onClick={() => removeShow(show.id)}
          >
            {t.tvDeleteShow}
          </button>
        </div>
      </div>
    );
  }

  function renderShowEditorCard(show: TvShowConfig, opts?: { sidePanel?: boolean }) {
    const displayTitle = resolveShowTitle(show, tvTitleLang);
    const isNew = newOrderMap.has(show.id);
    const scopedWeekday = opts?.sidePanel ? selectedWeekday : null;
    const activeTods: TvTimeOfDay[] = scopedWeekday
      ? getShowTimeSlotsForWeekday(show, scopedWeekday)
      : show.weekdays.length > 0
        ? normalizeTvTimeSlots(
            show.weekdays.flatMap((wd) => getShowTimeSlotsForWeekday(show, wd)),
            show.preferredTimeOfDay ?? 'evening',
          )
        : [show.preferredTimeOfDay ?? 'evening'];
    const info = airingInfo[show.id];
    const hiatus = isShowOnHiatus(show);

    function toggleTimeOfDay(opt: TvTimeOfDay) {
      if (scopedWeekday != null) {
        const currentSlots = getShowTimeSlotsForWeekday(show, scopedWeekday);
        const exists = currentSlots.includes(opt);
        if (exists && currentSlots.length <= 1) return;
        const nextSlots = exists
          ? currentSlots.filter((t0) => t0 !== opt)
          : normalizeTvTimeSlots([...currentSlots, opt]);
        const slotsMap = buildSlotsMap(show, [scopedWeekday]);
        slotsMap.set(scopedWeekday, nextSlots);
        patchShow(show.id, {
          weekdayTimeSlots: slotsMapToObject(slotsMap),
          preferredTimeOfDay: nextSlots[0],
        });
        return;
      }

      if (show.weekdays.length === 0) {
        patchShow(show.id, { preferredTimeOfDay: opt });
        return;
      }

      const existsAnywhere = activeTods.includes(opt);
      const slotsMap = buildSlotsMap(show);
      for (const wd of show.weekdays) {
        const cur = slotsMap.get(wd) ?? getShowTimeSlotsForWeekday(show, wd);
        if (existsAnywhere) {
          if (cur.length > 1 && cur.includes(opt)) {
            slotsMap.set(wd, cur.filter((t0) => t0 !== opt));
          }
        } else {
          slotsMap.set(wd, normalizeTvTimeSlots([...cur, opt]));
        }
      }
      const nextUnion = normalizeTvTimeSlots(
        show.weekdays.flatMap((wd) => slotsMap.get(wd) ?? []),
        opt,
      );
      patchShow(show.id, {
        weekdayTimeSlots: slotsMapToObject(slotsMap),
        preferredTimeOfDay: nextUnion[0] ?? opt,
      });
    }

    return (
      <div
        key={show.id}
        className={`tv-manage-item${opts?.sidePanel ? ' tv-side-inspector' : ''}`}
      >
        <div className="tv-manage-item__top">
          {show.posterPath ? (
            <img
              className="tv-thumb"
              src={`/api/tmdb/poster?path=${encodeURIComponent(show.posterPath)}`}
              alt=""
            />
          ) : (
            <div className="tv-thumb tv-thumb--empty">TV</div>
          )}

          <div className="tv-manage-item__head">
            <div className="tv-manage-item__title-row">
              <span className="tv-manage-item__title">{displayTitle}</span>
              {isNew && <span className="tv-new-badge">{t.tvNewBadge}</span>}
              {show.mode === 'airing' && hiatus && (
                <span className="tv-hiatus-pill">
                  {info?.nextWatchDate
                    ? t.tvHiatusNext(formatWeekdayDDMM(info.nextWatchDate, lang))
                    : t.tvHiatusThisWeek}
                </span>
              )}
            </div>
            <div className="tv-manage-item__controls">
              <div className="seg" role="group" aria-label={`${displayTitle} mode`}>
                <button
                  type="button"
                  className={`seg__btn btn--sm${show.mode === 'library' ? ' is-on' : ''}`}
                  aria-pressed={show.mode === 'library'}
                  onClick={() => switchMode(show, 'library')}
                >
                  {t.tvModeLibrary}
                </button>
                <button
                  type="button"
                  className={`seg__btn btn--sm${show.mode === 'airing' ? ' is-on' : ''}`}
                  aria-pressed={show.mode === 'airing'}
                  onClick={() => switchMode(show, 'airing')}
                >
                  {t.tvModeAiring}
                </button>
              </div>

              <div className="seg" role="group" aria-label={`${displayTitle} time of day`}>
                {scopedWeekday != null && (
                  <span className="tv-inspector-day-pill">{dayNames[scopedWeekday - 1]}</span>
                )}
                {TIME_OF_DAY_OPTIONS.map((opt) => {
                  const on = activeTods.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      className={`seg__btn btn--sm${on ? ' is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => toggleTimeOfDay(opt)}
                    >
                      {todLabel(opt, t)}
                    </button>
                  );
                })}
              </div>

              <label className="tv-runtime">
                <input
                  className="input tv-runtime__input"
                  type="number"
                  min={10}
                  max={240}
                  step={5}
                  aria-label={`${displayTitle} ${t.tvRuntimeShort}`}
                  value={show.runtimeMin}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 10) {
                      patchShow(show.id, { runtimeMin: Math.min(240, Math.round(v)) });
                    }
                  }}
                />
                <span>{t.tvRuntimeShort}</span>
              </label>
            </div>
          </div>

          <div className="tv-manage-item__right-actions">
            {opts?.sidePanel ? (
              <button
                type="button"
                className="btn btn--icon btn--ghost btn--sm"
                title={t.tvCloseEditor}
                aria-label={t.tvCloseEditor}
                onClick={() => {
                  setSelectedShowId(null);
                  setSelectedWeekday(null);
                }}
              >
                ✕
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--icon btn--ghost btn--sm"
                title={t.tvDeleteShow}
                aria-label={t.tvRemoveShowAria(displayTitle)}
                onClick={() => removeShow(show.id)}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {show.mode === 'library' ? (
          <div className="tv-manage-item__sched">
            <div className="tv-weekdays">
              {ALL_WEEKDAYS.map((wd) => {
                const on = show.weekdays.includes(wd);
                return (
                  <button
                    key={wd}
                    type="button"
                    className={`tv-wd-btn${on ? ' is-on' : ''}`}
                    aria-pressed={on}
                    onClick={() => toggleWeekday(show, wd)}
                  >
                    {dayNames[wd - 1]}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="tv-manage-item__sched">
            <div className="tv-airing-row">
              <div className="seg">
                {OFFSET_OPTIONS.map((off) => (
                  <button
                    key={off}
                    type="button"
                    className={`seg__btn btn--sm${show.airOffsetDays === off ? ' is-on' : ''}`}
                    aria-pressed={show.airOffsetDays === off}
                    onClick={() => patchShow(show.id, { airOffsetDays: off })}
                  >
                    {t.tvOffsetDay(off)}
                  </button>
                ))}
              </div>
              <div className="tv-weekdays">
                <button
                  type="button"
                  className={`tv-wd-btn tv-wd-btn--wide${show.weekdays.length === 0 ? ' is-on' : ''}`}
                  aria-pressed={show.weekdays.length === 0}
                  onClick={() => patchShow(show.id, { weekdays: [] })}
                >
                  {t.tvAiringImmediate}
                </button>
                {ALL_WEEKDAYS.map((wd) => {
                  const on = show.weekdays.includes(wd);
                  return (
                    <button
                      key={wd}
                      type="button"
                      className={`tv-wd-btn${on ? ' is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => toggleWeekday(show, wd)}
                    >
                      {dayNames[wd - 1]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        {opts?.sidePanel && (
          <div className="tv-side-inspector__foot">
            <button
              type="button"
              className="btn btn--danger btn--sm"
              aria-label={t.tvRemoveShowAria(displayTitle)}
              onClick={() => removeShow(show.id)}
            >
              {t.tvDeleteShow}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="dialog dialog--tv no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.tvDialogTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog__card dialog__card--tv">
        <div className="tv-head-row">
          <h3>{t.tvDialogTitle}</h3>
          <div className="tv-head-controls">
            <div className="seg" role="group" aria-label={t.tvDialogTitle}>
              <button
                type="button"
                className={`seg__btn btn--sm${viewMode === 'weekly' ? ' is-on' : ''}`}
                aria-pressed={viewMode === 'weekly'}
                onClick={() => setViewMode('weekly')}
              >
                {t.tvViewWeekShort}
              </button>
              <button
                type="button"
                className={`seg__btn btn--sm${viewMode === 'list' ? ' is-on' : ''}`}
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
              >
                {t.tvViewList}
              </button>
              <button
                type="button"
                className={`seg__btn btn--sm tv-tab-waiting${viewMode === 'waiting' ? ' is-on' : ''}`}
                aria-pressed={viewMode === 'waiting'}
                onClick={() => setViewMode('waiting')}
              >
                <span>
                  {t.tvViewWaiting}
                  {waitingShows.length > 0 ? ` (${waitingShows.length})` : ''}
                </span>
                {waitingReadyCount > 0 && (
                  <span className="tv-waiting-dot" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="seg" role="group" aria-label={t.tvTitleLangLabel}>
              <button
                type="button"
                className={`seg__btn btn--sm${tvTitleLang === 'en' ? ' is-on' : ''}`}
                aria-pressed={tvTitleLang === 'en'}
                title={t.tvTitleLangEn}
                onClick={() => void handleChangeTitleLanguage('en')}
              >
                EN
              </button>
              <button
                type="button"
                className={`seg__btn btn--sm${tvTitleLang === 'cs' ? ' is-on' : ''}`}
                aria-pressed={tvTitleLang === 'cs'}
                title={t.tvTitleLangCs}
                onClick={() => void handleChangeTitleLanguage('cs')}
              >
                CS
              </button>
            </div>

            <button
              type="button"
              className="btn btn--sm"
              onClick={onClose}
            >
              {t.close}
            </button>
          </div>
        </div>

        {keyStatus && (
          <div className="badge badge--ok" style={{ marginBottom: 8 }}>
            {keyStatus}
          </div>
        )}

        {!hasTmdbKey ? (
          <div className="tv-key-box">
            <div className="field">
              <label>{t.tmdbKeyLabel}</label>
              <div className="field field--row">
                <input
                  className="input"
                  style={{ flex: 1 }}
                  aria-label={t.tmdbKeyLabel}
                  type="password"
                  value={tmdbKeyInput}
                  onChange={(e) => setTmdbKeyInput(e.target.value)}
                  placeholder={t.tmdbKeyPlaceholder}
                />
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={savingKey || !tmdbKeyInput.trim()}
                  onClick={() => void handleSaveTmdbKey()}
                >
                  {t.tmdbSaveKey}
                </button>
              </div>
              <div className="dialog__hint">{t.tmdbKeyMissingHint}</div>
            </div>
          </div>
        ) : (
          <div className="tv-search">
            <div className="tv-sub-row">
              <input
                className="input tv-search__input"
                aria-label={t.tvSearchPlaceholder}
                placeholder={t.tvSearchPlaceholder}
                value={query}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuery(next);
                  if (next.trim().length < 2) {
                    setResults([]);
                    setSearching(false);
                    setSearchError(null);
                  }
                }}
              />
              {viewMode === 'weekly' && (
                <div className="tv-legend">
                  <span className="tv-legend__item">
                    <span className="tv-legend__swatch tv-legend__swatch--lib" />
                    {t.tvModeLibrary}
                  </span>
                  <span className="tv-legend__item">
                    <span className="tv-airing-dot" />
                    {t.tvModeAiring}
                  </span>
                  <span className="tv-legend__item">
                    <span className="tv-legend__swatch tv-legend__swatch--hiatus" />
                    {t.tvLegendHiatus}
                  </span>
                  <button
                    type="button"
                    className={`tv-hiatus-toggle${hideHiatus ? ' is-on' : ''}`}
                    aria-pressed={hideHiatus}
                    onClick={() => void updateSettings({ tvHideHiatus: !hideHiatus })}
                  >
                    {t.tvHideHiatus}
                  </button>
                </div>
              )}
            </div>
            {activeSearching && <div className="dialog__hint">{t.tvSearching}</div>}
            {activeSearchError && (
              <div className="toolbar__banner toolbar__banner--error" style={{ borderRadius: 4, marginTop: 6 }}>
                <span>{activeSearchError}</span>
              </div>
            )}
            {!activeSearching && trimmedQuery.length >= 2 && activeResults.length === 0 && !activeSearchError && (
              <div className="dialog__hint">{t.tvNoResults}</div>
            )}
            {activeResults.length > 0 && (
              <div className="tv-search__results">
                {activeResults.map((r) => {
                  const alreadyAdded = tvShows.some((s) => s.tmdbId === r.tmdbId);
                  return (
                    <div
                      key={r.tmdbId}
                      className="tv-search__row"
                      draggable
                      onDragStart={(e) => startDrag(e, { kind: 'search', item: r })}
                      onDragEnd={endDrag}
                    >
                      <span className="tv-drag-grip" aria-hidden="true">⋮⋮</span>
                      {r.posterUrl ? (
                        <img className="tv-thumb" src={r.posterUrl} alt="" draggable={false} />
                      ) : (
                        <div className="tv-thumb tv-thumb--empty">TV</div>
                      )}
                      <div className="tv-search__meta">
                        <div className="tv-search__name">{r.name}</div>
                        <div className="tv-search__sub">
                          {[r.originalName !== r.name ? r.originalName : '', r.firstAirYear].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn--sm${alreadyAdded ? '' : ' btn--primary'}`}
                        disabled={alreadyAdded || addingTmdbId === r.tmdbId}
                        onClick={() => void addOrAssignSearchResult(r)}
                      >
                        {alreadyAdded ? t.tvAddedShowBtn : t.tvAddShowBtn}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {viewMode === 'weekly' ? (
          <div className={`tv-workspace${selectedShow ? ' tv-workspace--has-inspector' : ''}`}>
            <div className="tv-weekly-wrap">
              <div className="tv-matrix">
                <div className="tv-matrix__head">
                  <div className="tv-matrix__corner" />
                  {TIME_OF_DAY_OPTIONS.map((tod) => (
                    <div key={tod} className="tv-matrix__colhead">
                      <span>{todLabel(tod, t)}</span>
                      <span className="tv-matrix__colhead-budget">
                        {formatCompactMin(SLOT_BUDGET_MIN[tod])}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="tv-matrix__body">
                  {matrixRows.map((row) => (
                    <div key={row.wd} data-weekday={row.wd} className="tv-matrix__row">
                      <div className="tv-matrix__day">{row.dayLabel}</div>
                      {TIME_OF_DAY_OPTIONS.map((tod) => {
                        const cellKey: CellDropTarget = `${row.wd}:${tod}`;
                        const isOver = dropTarget === cellKey;
                        const entries = row.byTod[tod];
                        const activeEntries = entries.filter(
                          ({ show }) => !isShowOnHiatus(show, row.wd),
                        );
                        const totalMin = activeEntries.reduce(
                          (sum, { show }) => sum + (show.runtimeMin || 45),
                          0,
                        );
                        const budget = SLOT_BUDGET_MIN[tod];
                        const ratio = totalMin / budget;
                        const loadLevel: 'ok' | 'full' | 'over' =
                          ratio > 1 ? 'over' : ratio >= 0.75 ? 'full' : 'ok';
                        const denom = Math.max(budget, totalMin);
                        const barHasActive = activeEntries.some(
                          ({ show }) =>
                            hoveredShowId === show.id || selectedShowId === show.id,
                        );
                        return (
                          <div
                            key={tod}
                            data-weekday={row.wd}
                            data-tod={tod}
                            className={`tv-matrix__cell${isOver ? ' is-drop-target' : ''}`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dropTarget !== cellKey) setDropTarget(cellKey);
                            }}
                            onDragLeave={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setDropTarget((cur) => (cur === cellKey ? null : cur));
                              }
                            }}
                            onDrop={(e) => handleDropOnCell(e, row.wd, tod)}
                          >
                            {totalMin > 0 && (
                              <span
                                className={`tv-cell-total tv-cell-total--${loadLevel}`}
                                title={`${formatCompactMin(totalMin)} / ${formatCompactMin(budget)}`}
                              >
                                {formatCompactMin(totalMin)}
                              </span>
                            )}
                            {entries.map(({ show, isAutoAiring }) =>
                              renderPosterTile(show, {
                                fromDay: isAutoAiring ? 'airing' : row.wd,
                                wd: row.wd,
                                tod,
                                dayLabel: row.dayLabel,
                                isAutoAiring,
                              }),
                            )}
                            {totalMin > 0 && (
                              <div
                                className={`tv-cell-bar tv-cell-bar--${loadLevel}${barHasActive ? ' has-active' : ''}`}
                              >
                                {activeEntries.map(({ show }) => {
                                  const runtime = show.runtimeMin || 45;
                                  const title = resolveShowTitle(show, tvTitleLang);
                                  const segActive =
                                    hoveredShowId === show.id || selectedShowId === show.id;
                                  return (
                                    <span
                                      key={show.id}
                                      className={`tv-cell-bar__seg${segActive ? ' is-active' : ''}`}
                                      style={{ width: `${(runtime / denom) * 100}%` }}
                                      title={`${title} · ${formatCompactMin(runtime)}`}
                                      onMouseEnter={() => setHoveredShowId(show.id)}
                                      onMouseLeave={() =>
                                        setHoveredShowId((cur) => (cur === show.id ? null : cur))
                                      }
                                      onClick={() => {
                                        if (selectedShowId === show.id && selectedWeekday === row.wd) {
                                          setSelectedShowId(null);
                                          setSelectedWeekday(null);
                                        } else {
                                          setSelectedShowId(show.id);
                                          setSelectedWeekday(row.wd);
                                        }
                                      }}
                                    />
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {(airingFallbackShows.length > 0 || isDragging) && (
                <div
                  data-drop-zone="airing"
                  className={`tv-weekly__extra tv-weekly__extra--airing${dropTarget === 'airing' ? ' is-drop-target' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dropTarget !== 'airing') setDropTarget('airing');
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropTarget((cur) => (cur === 'airing' ? null : cur));
                    }
                  }}
                  onDrop={handleDropOnAiring}
                >
                  <div className="tv-weekly__extra-title">
                    <span className="tv-airing-dot" aria-hidden="true" />
                    <span>{t.tvWeeklyAiringOnRelease}</span>
                  </div>
                  <div className="tv-tile-strip">
                    {airingFallbackShows.length === 0 ? (
                      <span className="tv-weekly__empty">{t.tvDropHere}</span>
                    ) : (
                      airingFallbackShows.map((show) =>
                        renderPosterTile(show, { fromDay: 'airing', isAutoAiring: true }),
                      )
                    )}
                  </div>
                </div>
              )}

              {unassignedLibraryShows.length > 0 && (
                <div className="tv-weekly__extra">
                  <div className="tv-weekly__extra-title">{t.tvWeeklyUnassigned}</div>
                  <div className="tv-tile-strip">
                    {unassignedLibraryShows.map((show) =>
                      renderPosterTile(show, { fromDay: 'unassigned' }),
                    )}
                  </div>
                </div>
              )}
            </div>

            {selectedShow && (
              <aside className="tv-side-col" aria-label={resolveShowTitle(selectedShow, tvTitleLang)}>
                {renderSideInspector(selectedShow)}
              </aside>
            )}
          </div>
        ) : viewMode === 'list' ? (
          <div className="tv-manage-list">
            {sortedShows.length === 0 ? (
              <div className="dialog__hint">{t.tvEmptyListHint}</div>
            ) : (
              sortedShows.map((show) => renderShowEditorCard(show))
            )}
          </div>
        ) : (
          <div className="tv-waiting-list">
            {waitingShows.length === 0 ? (
              <div className="dialog__hint">{t.tvWaitingEmptyHint}</div>
            ) : (
              waitingShows.map((show) => {
                const displayTitle = resolveShowTitle(show, tvTitleLang);
                const info = airingInfo[show.id];
                const isReady = Boolean(info?.isAiringThisWeek);
                const nextDate = info?.nextWatchDate ?? null;
                return (
                  <div
                    key={show.id}
                    className={`tv-waiting-card${isReady ? ' is-ready' : ''}`}
                  >
                    {show.posterPath ? (
                      <img
                        className="tv-thumb"
                        src={`/api/tmdb/poster?path=${encodeURIComponent(show.posterPath)}`}
                        alt=""
                      />
                    ) : (
                      <div className="tv-thumb tv-thumb--empty">TV</div>
                    )}
                    <div className="tv-waiting-card__info">
                      <span className="tv-waiting-card__title">{displayTitle}</span>
                      <span className={`tv-waiting-card__status${isReady ? ' is-ready' : ''}`}>
                        {isReady
                          ? t.tvWaitingNewSeasonAiring
                          : nextDate
                            ? t.tvWaitingNextDate(formatWeekdayDDMM(nextDate, lang))
                            : t.tvWaitingNoDate}
                      </span>
                    </div>
                    <div className="tv-waiting-card__actions">
                      <button
                        type="button"
                        className={`btn btn--sm${isReady ? ' btn--primary' : ''}`}
                        onClick={() => setShowWaiting(show.id, false)}
                      >
                        {t.tvRestoreShowBtn}
                      </button>
                      <button
                        type="button"
                        className="btn btn--icon btn--ghost btn--sm"
                        title={t.tvDeleteShow}
                        aria-label={t.tvRemoveShowAria(displayTitle)}
                        onClick={() => removeShow(show.id)}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
