import { useEffect, useRef, useState } from 'react';
import { addDaysISO, clamp, snapMinutes } from '../../shared/date.ts';
import type { BookConfig, DayMovieItem, DayTvShowItem } from '../../shared/types.ts';
import { usePlanner, todayISO, type CreatorAnchor } from '../store/usePlanner';
import { BlockView } from './BlockView';
import { BooksDialog } from './BooksDialog';
import { Legend } from './Legend';
import { MobileNav, type MobileTab } from './MobileNav';
import { MobileSummaryPanel } from './MobileSummaryPanel';
import { MoviesDialog } from './MoviesDialog';
import { PlusIcon } from './TaskIcons';
import { TodoistSidebar } from './TodoistSidebar';
import { TvShowsDialog } from './TvShowsDialog';
import { VersionBadge } from './VersionBadge';
import { numberTodoistTasks } from '../core/barcode';
import { cleanBirthdayName, formatGroupedBirthdays } from '../core/birthdays';
import { extractPaletteFromImageUrl, isNearWhiteColor } from '../core/bookColor';
import { layoutDay, minutesFromPoint, type Segment } from '../core/layout';
import { fitPage } from '../core/pageFit';
import { findNextFreeSlot, groupSidebarTasks } from '../core/reconcile';
import { plainTaskLabel } from '../core/taskText';
import { SNAP } from '../core/time';
import { mergeTvDayItems } from '../core/tvShows';
import { analyzeWellbeing } from '../core/wellbeing';
import { formatWeekdayDDMM, useT } from '../i18n';
import './planner.css';

function weekdayLabel(dateISO: string, locale: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
}

function localDateISO(d: Date): string {
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function Planner({
  onOpenSettings,
  onOpenBooks,
  onOpenTvShows,
  onOpenMovies,
}: {
  onOpenSettings?: () => void;
  onOpenBooks?: () => void;
  onOpenTvShows?: () => void;
  onOpenMovies?: () => void;
}) {
  const { lang, t, locale } = useT();
  const doc = usePlanner((s) => s.doc);
  const settings = usePlanner((s) => s.settings);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const tvAiringByDate = usePlanner((s) => s.tvAiringByDate);
  const onAirByDate = usePlanner((s) => s.onAirByDate);
  const scheduleTvShowOnGrid = usePlanner((s) => s.scheduleTvShowOnGrid);
  const scheduleMovieOnGrid = usePlanner((s) => s.scheduleMovieOnGrid);
  const placeBookOnGrid = usePlanner((s) => s.placeBookOnGrid);
  const dragPreview = usePlanner((s) => s.dragPreview);
  const creatorPreview = usePlanner((s) => s.creatorPreview);
  const hoveredWellbeingIssueId = usePlanner((s) => s.hoveredWellbeingIssueId);
  const birthdays = usePlanner((s) => s.birthdays);
  const upcomingBirthdays = usePlanner((s) => s.upcomingBirthdays);
  const allDayEvents = usePlanner((s) => s.allDayEvents);
  const todoistTasks = usePlanner((s) => s.todoistTasks);
  const selectedId = usePlanner((s) => s.selectedId);
  const select = usePlanner((s) => s.select);
  const [now, setNow] = useState(() => new Date());
  const [mobileTab, setMobileTab] = useState<MobileTab>('day');
  const [localTvOpen, setLocalTvOpen] = useState(false);
  const [localBooksOpen, setLocalBooksOpen] = useState(false);
  const [localMoviesOpen, setLocalMoviesOpen] = useState(false);
  const [bookDropPreview, setBookDropPreview] = useState<{ startMin: number; durMin: number } | null>(null);
  const [screenRowH, setScreenRowH] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const draggingBookRef = useRef<BookConfig | null>(null);
  const draggingTvRef = useRef<DayTvShowItem | null>(null);
  const draggingMovieRef = useRef<DayMovieItem | null>(null);
  const coloredPosterBlocksRef = useRef<Set<string>>(new Set());

  const openBooks = onOpenBooks ?? (() => setLocalBooksOpen(true));
  const openTvShows = onOpenTvShows ?? (() => setLocalTvOpen(true));
  const openMovies = onOpenMovies ?? (() => setLocalMoviesOpen(true));
  const activeBooks = (settings.books ?? []).slice(0, 3);
  const onAirForDay = doc && secretsStatus.onAirConnected ? onAirByDate[doc.date] : undefined;
  const dayMovies = (() => {
    const manual = doc?.movies ?? [];
    if (!onAirForDay) return manual;
    const merged = [...onAirForDay.movies];
    for (const m of manual) {
      const dup = merged.some(
        (x) => (m.onAirItemId && x.onAirItemId === m.onAirItemId) || x.title.toLowerCase() === m.title.toLowerCase(),
      );
      if (!dup) merged.push(m);
    }
    return merged;
  })();

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const hourCount = doc ? doc.endHour - doc.startHour + 1 : 18;
  useEffect(() => {
    function recomputeRowH() {
      if (typeof window === 'undefined' || window.innerHeight <= 0) return;
      // On mobile/narrow viewports, bypass desktop viewport-squeezing so CSS uses 48px touch rows
      if (window.innerWidth <= 860) {
        setScreenRowH(null);
        return;
      }
      const gridEl = gridRef.current;
      if (!gridEl) return;
      const top = gridEl.getBoundingClientRect().top;
      if (top <= 0) return;
      // Reserve bottom breathing room for page bottom padding + stage bottom padding + grid border
      const avail = window.innerHeight - top - 24;
      if (avail <= 0) return;
      const next = Math.max(18, Math.min(44, Math.floor(avail / Math.max(1, hourCount))));
      setScreenRowH((prev) => (prev === next ? prev : next));
    }
    recomputeRowH();
    const raf = window.requestAnimationFrame(recomputeRowH);
    window.addEventListener('resize', recomputeRowH);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recomputeRowH) : null;
    const masthead = gridRef.current?.parentElement?.querySelector('.page__masthead');
    if (ro && masthead) ro.observe(masthead);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', recomputeRowH);
      ro?.disconnect();
    };
  }, [hourCount, doc?.date, birthdays.length, allDayEvents.length, dayMovies.length]);

  // Backfill dominant poster color on any TV/movie block not yet locked or stuck near-white
  useEffect(() => {
    if (!doc) return;
    const docDate = doc.date;
    for (const b of doc.blocks) {
      const needsFix = !b.lockColor || isNearWhiteColor(b.color);
      if (!needsFix) continue;
      if (!b.sourceId?.startsWith('tv:') && !b.sourceId?.startsWith('movie:')) continue;
      const attemptKey = `${b.id}:${b.color}`;
      if (coloredPosterBlocksRef.current.has(attemptKey)) continue;

      let posterUrl = b.coverUrl;
      if (!posterUrl && b.sourceId.startsWith('tv:')) {
        const showId = b.sourceId.slice(3).split(':')[0];
        const show = (settings.tvShows ?? []).find((s) => s.id === showId);
        if (show?.posterPath) {
          posterUrl = `/api/tmdb/poster?path=${encodeURIComponent(show.posterPath)}`;
        }
      }
      if (!posterUrl) continue;

      coloredPosterBlocksRef.current.add(attemptKey);
      void extractPaletteFromImageUrl(posterUrl).then(({ dominantColor }) => {
        const curDoc = usePlanner.getState().doc;
        if (!curDoc || curDoc.date !== docDate) return;
        const stillExists = curDoc.blocks.find((x) => x.id === b.id);
        if (!stillExists) return;
        if (stillExists.lockColor && !isNearWhiteColor(stillExists.color)) return;
        usePlanner.getState().edit(b.id, { color: dominantColor, lockColor: true });
      });
    }
  }, [doc, settings.tvShows]);

  if (!doc) return null;

  const hours: number[] = [];
  for (let h = doc.startHour; h <= doc.endHour; h++) hours.push(h);
  const [yStr, mStr, dStr] = doc.date.split('-');

  const nowHour = now.getHours();
  const nowMinuteFrac = now.getMinutes() + now.getSeconds() / 60;
  const showNowSlider = doc.date === localDateISO(now) && nowHour >= doc.startHour && nowHour <= doc.endHour;
  const nowRowIndex = nowHour - doc.startHour;
  const nowLeftPct = (nowMinuteFrac / 60) * 100;
  const nowLabel = `${String(nowHour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const segsByBlock = new Map<string, Segment[]>();
  for (const s of layoutDay(doc.blocks, doc.startHour, doc.endHour)) {
    const arr = segsByBlock.get(s.blockId);
    if (arr) arr.push(s);
    else segsByBlock.set(s.blockId, [s]);
  }

  const taskRefs = numberTodoistTasks(doc.blocks);
  const refMap = new Map(taskRefs.map((t) => [t.id, t.n]));
  const legendRows = taskRefs.map((t) => {
    const b = doc.blocks.find((x) => x.id === t.id)!;
    return { n: t.n, label: plainTaskLabel(b.label), value: b.sourceId! };
  });

  const todayBdays = upcomingBirthdays.today.length > 0 ? upcomingBirthdays.today : birthdays;
  const nextWeekBdays = upcomingBirthdays.nextWeek;
  const thisMonthBdays = upcomingBirthdays.thisMonth;
  const birthdayTiers =
    (todayBdays.length > 0 ? 1 : 0)
    + (nextWeekBdays.length > 0 ? 1 : 0)
    + (thisMonthBdays.length > 0 ? 1 : 0);

  const dayTvItems = onAirForDay
    ? onAirForDay.shows
    : mergeTvDayItems(
        doc.date,
        settings.tvShows ?? [],
        tvAiringByDate[doc.date] ?? [],
        settings.tvTitleLanguage === 'cs' ? 'cs' : 'en',
      );

  const fit = fitPage({
    hourCount: hours.length,
    legendEntries: legendRows.length,
    hasBirthdays: birthdayTiers > 0,
    birthdayTiers,
    hasAllDayEvents: allDayEvents.length > 0,
    hasTvShows: dayTvItems.length > 0 || activeBooks.length > 0 || dayMovies.length > 0,
  });

  function onGridPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.block, .block-bar')) return;
    const state = usePlanner.getState();
    if (state.selectedId) {
      state.select(null);
      return;
    }
    const d = state.doc;
    if (!d) return;
    const layer = document.querySelector('.blocks');
    if (!layer) return;

    const getRowH = (rect: DOMRect) => (rect.height > 0 ? rect.height / hours.length : fit.rowH);
    const initialRect = layer.getBoundingClientRect();
    const originMin = minutesFromPoint(e.clientX, e.clientY, initialRect, d.startHour, d.endHour, getRowH(initialRect));

    // Touch tap-to-add without hijacking vertical scroll (pan-y)
    if (e.pointerType === 'touch') {
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;
      function onMoveTouch(ev: PointerEvent) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10) moved = true;
      }
      function cleanupTouch() {
        window.removeEventListener('pointermove', onMoveTouch);
        window.removeEventListener('pointerup', onUpTouch);
        window.removeEventListener('pointercancel', cleanupTouch);
      }
      function onUpTouch(ev: PointerEvent) {
        cleanupTouch();
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) <= 10) {
          usePlanner.getState().openCreator({ startMin: originMin, durationMin: 15, anchorRect: null });
        }
      }
      window.addEventListener('pointermove', onMoveTouch);
      window.addEventListener('pointerup', onUpTouch);
      window.addEventListener('pointercancel', cleanupTouch);
      return;
    }

    let paint = { startMin: originMin, durMin: 15 };
    state.setDragPreview(paint);

    function onMove(ev: PointerEvent) {
      const activeLayer = document.querySelector('.blocks');
      if (!activeLayer) return;
      const rect = activeLayer.getBoundingClientRect();
      const curMin = minutesFromPoint(ev.clientX, ev.clientY, rect, d!.startHour, d!.endHour, getRowH(rect));
      const startMin = Math.min(originMin, curMin);
      // A plain click keeps the 15-min default; dragging paints in half-quarter steps.
      const endMin = curMin === originMin ? originMin + 15 : Math.max(originMin, curMin) + SNAP;
      paint = { startMin, durMin: endMin - startMin };
      usePlanner.getState().setDragPreview(paint);
    }

    function cleanup() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    }

    function onUp() {
      cleanup();
      usePlanner.getState().setDragPreview(null);
      const activeLayer = document.querySelector('.blocks');
      const rect = activeLayer?.getBoundingClientRect();
      let anchorRect: CreatorAnchor | null = null;
      if (rect && rect.width > 0 && rect.height > 0) {
        const liveRowH = rect.height / hours.length;
        const segs = layoutDay(
          [{ id: '__anchor__', label: '', startMin: paint.startMin, endMin: paint.startMin + paint.durMin, color: '', source: 'manual' }],
          d!.startHour,
          d!.endHour,
        );
        const first = segs[0];
        if (first) {
          const left = rect.left + (first.leftPct / 100) * rect.width;
          const width = (first.widthPct / 100) * rect.width;
          const top = rect.top + first.rowIndex * liveRowH;
          anchorRect = { top, left, right: left + width, bottom: top + liveRowH };
        }
      }
      usePlanner.getState().openCreator({
        startMin: paint.startMin,
        durationMin: paint.durMin,
        anchorRect,
      });
    }

    function onCancel() {
      cleanup();
      usePlanner.getState().setDragPreview(null);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  const activePreview = dragPreview ?? bookDropPreview ?? creatorPreview;
  const wellbeingReport = analyzeWellbeing(doc, settings.wellbeing);
  const hoveredIssue = wellbeingReport.issues.find((i) => i.id === hoveredWellbeingIssueId) ?? null;

  const pendingTodoistCount = secretsStatus.hasTodoistToken
    ? (() => {
        const g = groupSidebarTasks(doc, todoistTasks, todayISO());
        return g.overdue.length + g.primary.length + g.carryOver.length;
      })()
    : 0;
  const hasMediaAlert = todayBdays.length > 0 || dayTvItems.length > 0 || dayMovies.length > 0;

  return (
    <div
      className="stage"
      data-mobile-tab={mobileTab}
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('.grid, .block-bar')) select(null);
      }}
    >
      <div
        className="page"
        style={{
          '--print-row-h': `${fit.rowH}px`,
          '--hour-count': hours.length,
          ...(screenRowH ? { '--row-h': `${screenRowH}px` } : {}),
        } as React.CSSProperties}
      >
        <div className="page__masthead">
          <div className="page__masthead-main">
            <div className="page__header">
              <div className="page__date-hero">
                <span className="page__date-wd">{weekdayLabel(doc.date, locale)}</span>
                <span className="page__date-num">{Number(dStr)}. {Number(mStr)}. {yStr}</span>
                <VersionBadge />
              </div>
              {allDayEvents.length > 0 && (
                <div className="page__allday" aria-label={t.allDayEventsLabel}>
                  {allDayEvents.map((ev) => (
                    <span
                      key={ev.id}
                      className="page__allday-chip"
                      style={{ borderLeftColor: ev.color || '#18181b' }}
                      title={ev.calendarName}
                    >
                      {ev.summary}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {doc.quote && <div className="page__quote">{doc.quote}</div>}

            {birthdayTiers > 0 && (
              <div className="page__birthdays" aria-label={t.birthdaysLabel}>
                {todayBdays.length > 0 && (
                  <div className="page__bday-row page__bday-row--today">
                    <span className="page__bday-badge">{t.bdayTodayBadge}</span>
                    <span className="page__bday-names">
                      {todayBdays.map(cleanBirthdayName).filter(Boolean).join(', ')}
                    </span>
                  </div>
                )}
                {nextWeekBdays.length > 0 && (() => {
                  const isTomorrowBday =
                    nextWeekBdays.length === 1 && nextWeekBdays[0].date === addDaysISO(doc.date, 1);
                  return (
                    <div className="page__bday-row page__bday-row--week">
                      <span className={`page__bday-label page__bday-label--week${isTomorrowBday ? ' page__bday-label--tomorrow' : ''}`}>
                        {isTomorrowBday ? t.tomorrow : t.bdayThisWeek}
                      </span>
                      <span className="page__bday-list">
                        {formatGroupedBirthdays(nextWeekBdays, (d) => formatWeekdayDDMM(d, lang))}
                      </span>
                    </div>
                  );
                })()}
                {thisMonthBdays.length > 0 && (
                  <div className="page__bday-row page__bday-row--month">
                    <span className="page__bday-label">{t.bdayThisMonth}</span>
                    <span className="page__bday-list">
                      {formatGroupedBirthdays(thisMonthBdays, (d) => formatWeekdayDDMM(d, lang))}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {(() => {
            const hasBooks = activeBooks.length > 0;
            const hasWatch = dayTvItems.length > 0 || dayMovies.length > 0;
            if (!hasBooks && !hasWatch) return null;
            return (
              <div className="page__tv-corner" aria-label={t.tvMastheadAria}>
                <div className="masthead-posters">
                  {hasBooks && (
                    <div className="book-shelf" aria-label={t.bookMastheadAria}>
                      {activeBooks.map((book) => (
                        <div
                          key={book.id}
                          className="book-card"
                          draggable
                          title={`${book.title} — ${t.bookDragHint}`}
                          onDragStart={(e) => {
                            draggingBookRef.current = book;
                            try {
                              e.dataTransfer.setData('application/x-timebo-book', book.id);
                              e.dataTransfer.effectAllowed = 'copy';
                            } catch {
                              // fallback to ref
                            }
                          }}
                          onDragEnd={() => {
                            draggingBookRef.current = null;
                            setBookDropPreview(null);
                          }}
                        >
                          <div
                            className="book-card__cover-wrap"
                            style={{ borderColor: book.dominantColor }}
                          >
                            <button
                              type="button"
                              className="book-card__cover-btn"
                              aria-label={`${book.title} — ${t.bookManageTitle}`}
                              onClick={openBooks}
                            >
                              {book.coverUrl ? (
                                <img
                                  className="book-card__cover"
                                  src={book.coverUrl}
                                  alt={book.title}
                                  loading="eager"
                                  draggable={false}
                                />
                              ) : (
                                <span
                                  className="book-card__fallback"
                                  style={{ background: book.dominantColor }}
                                >
                                  {book.title.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                            </button>
                            <span
                              className="book-card__spine"
                              style={{ background: book.dominantColor }}
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {hasBooks && hasWatch && (
                    <div className="masthead-divider" aria-hidden="true" />
                  )}

                  {hasWatch && (
                    <div className="tv-shelf">
                      {dayTvItems.map((item) => {
                        const tod = item.preferredTimeOfDay ?? 'evening';
                        const tvSourceId =
                          (item.slotCountOnDay ?? 1) > 1 ? `tv:${item.showId}:${tod}` : `tv:${item.showId}`;
                        const nameLower = item.name.trim().toLowerCase();
                        const alreadyOnGrid = doc.blocks.some((b) => {
                          if (b.sourceId === tvSourceId) return true;
                          if (!b.sourceId?.startsWith('tv:') || !nameLower) return false;
                          const lbl = b.label.trim().toLowerCase();
                          return lbl === nameLower || lbl.startsWith(`${nameLower} ·`);
                        });
                        return (
                          <div
                            key={`${item.showId}:${tod}`}
                            className={`tv-card${item.mode === 'airing' ? ' tv-card--airing' : ''}`}
                            draggable
                            onDragStart={(e) => {
                              draggingTvRef.current = item;
                              try {
                                e.dataTransfer.setData('application/x-timebo-tv', `${item.showId}:${tod}`);
                                e.dataTransfer.effectAllowed = 'copy';
                              } catch {
                                // fallback to ref
                              }
                            }}
                            onDragEnd={() => {
                              draggingTvRef.current = null;
                              setBookDropPreview(null);
                            }}
                          >
                            <div className="tv-card__poster-wrap">
                              <button
                                type="button"
                                className="tv-card__poster-btn"
                                title={t.tvManageTitle}
                                aria-label={`${item.name} — ${t.tvManageTitle}`}
                                onClick={openTvShows}
                              >
                                {item.posterUrl ? (
                                  <img
                                    className="tv-card__poster"
                                    src={item.posterUrl}
                                    alt={item.name}
                                    loading="eager"
                                    draggable={false}
                                  />
                                ) : (
                                  <span className="tv-card__fallback">{item.name.slice(0, 2).toUpperCase()}</span>
                                )}
                              </button>
                              {!alreadyOnGrid && (
                                <button
                                  type="button"
                                  className="tv-card__sched no-print"
                                  title={t.tvScheduleSlot(item.preferredTimeOfDay ?? 'evening', item.runtimeMin)}
                                  aria-label={`${item.name} — ${t.tvScheduleSlot(item.preferredTimeOfDay ?? 'evening', item.runtimeMin)}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    scheduleTvShowOnGrid(item);
                                  }}
                                >
                                  +
                                </button>
                              )}
                            </div>
                            {item.episodeCode && (
                              <div className="tv-card__caption">
                                <div className="tv-card__ep" title={item.episodeName || item.episodeCode}>
                                  {item.episodeCode}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {dayMovies.map((movie) => {
                        const movieKey = movie.onAirItemId ? `onair:${movie.onAirItemId}` : String(movie.tmdbId);
                        const movieSourceId = `movie:${movieKey}`;
                        const alreadyOnGrid = doc.blocks.some((b) => b.sourceId === movieSourceId);
                        const posterSrc =
                          movie.posterUrl
                          ?? (movie.posterPath ? `/api/tmdb/poster?path=${encodeURIComponent(movie.posterPath)}` : null);
                        return (
                          <div
                            key={`movie:${movieKey}`}
                            className="movie-card"
                            draggable
                            onDragStart={(e) => {
                              draggingMovieRef.current = movie;
                              try {
                                e.dataTransfer.setData('application/x-timebo-movie', movieKey);
                                e.dataTransfer.effectAllowed = 'copy';
                              } catch {
                                // fallback to ref
                              }
                            }}
                            onDragEnd={() => {
                              draggingMovieRef.current = null;
                              setBookDropPreview(null);
                            }}
                          >
                            <div className="movie-card__poster-wrap">
                              <button
                                type="button"
                                className="movie-card__poster-btn"
                                title={`${movie.title} — ${t.movieManageTitle}`}
                                aria-label={`${movie.title} — ${t.movieManageTitle}`}
                                onClick={openMovies}
                              >
                                {posterSrc ? (
                                  <img
                                    className="movie-card__poster"
                                    src={posterSrc}
                                    alt={movie.title}
                                    loading="eager"
                                    draggable={false}
                                  />
                                ) : (
                                  <span className="tv-card__fallback">{movie.title.slice(0, 2).toUpperCase()}</span>
                                )}
                              </button>
                              {!alreadyOnGrid && (
                                <button
                                  type="button"
                                  className="tv-card__sched no-print"
                                  title={t.onAirMovieScheduleSlot(movie.runtimeMin)}
                                  aria-label={`${movie.title} — ${t.onAirMovieScheduleSlot(movie.runtimeMin)}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    scheduleMovieOnGrid(movie);
                                  }}
                                >
                                  +
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        <div className="colhead">
          {['00', '15', '30', '45'].map((c) => (
            <div key={c}>:{c}</div>
          ))}
        </div>

        <div
          ref={gridRef}
          className={`grid${dragPreview || bookDropPreview ? ' grid--half-guides' : ''}`}
          onPointerDown={onGridPointerDown}
          onDragOver={(e) => {
            const bookId =
              draggingBookRef.current?.id
              || e.dataTransfer?.getData?.('application/x-timebo-book');
            const tvKey =
              draggingTvRef.current
                ? `${draggingTvRef.current.showId}:${draggingTvRef.current.preferredTimeOfDay ?? 'evening'}`
                : e.dataTransfer?.getData?.('application/x-timebo-tv');
            const movieKey =
              draggingMovieRef.current
                ? (draggingMovieRef.current.onAirItemId ? `onair:${draggingMovieRef.current.onAirItemId}` : String(draggingMovieRef.current.tmdbId))
                : e.dataTransfer?.getData?.('application/x-timebo-movie');
            if (!bookId && !tvKey && !movieKey) return;
            e.preventDefault();
            const blocksEl = e.currentTarget.querySelector('.blocks');
            if (!blocksEl) return;
            const rect = blocksEl.getBoundingClientRect();
            const liveRowH = rect.height > 0 ? rect.height / hours.length : fit.rowH;
            const rawStart = minutesFromPoint(e.clientX, e.clientY, rect, doc.startHour, doc.endHour, liveRowH);
            const dayStart = doc.startHour * 60;
            const dayEnd = (doc.endHour + 1) * 60;
            let durMin = 15;
            if (tvKey) {
              const show = draggingTvRef.current
                || dayTvItems.find((s) => `${s.showId}:${s.preferredTimeOfDay ?? 'evening'}` === tvKey);
              durMin = clamp(snapMinutes(show?.runtimeMin || 45), Math.min(15, dayEnd - dayStart), dayEnd - dayStart);
            } else if (movieKey) {
              const movie = draggingMovieRef.current
                || dayMovies.find((m) => (m.onAirItemId ? `onair:${m.onAirItemId}` : String(m.tmdbId)) === movieKey);
              const rawDur = Math.round((movie?.runtimeMin || 120) / 15) * 15;
              durMin = clamp(rawDur, Math.min(30, dayEnd - dayStart), dayEnd - dayStart);
            }
            const startMin = clamp(snapMinutes(rawStart), dayStart, dayEnd - durMin);
            setBookDropPreview({ startMin, durMin });
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setBookDropPreview(null);
            }
          }}
          onDrop={(e) => {
            const bookId =
              draggingBookRef.current?.id
              || e.dataTransfer?.getData?.('application/x-timebo-book');
            const book =
              draggingBookRef.current
              || activeBooks.find((b) => b.id === bookId)
              || null;
            const tvKey =
              draggingTvRef.current
                ? `${draggingTvRef.current.showId}:${draggingTvRef.current.preferredTimeOfDay ?? 'evening'}`
                : e.dataTransfer?.getData?.('application/x-timebo-tv');
            const tvShow =
              draggingTvRef.current
              || dayTvItems.find((s) => `${s.showId}:${s.preferredTimeOfDay ?? 'evening'}` === tvKey)
              || null;
            const movieKey =
              draggingMovieRef.current
                ? (draggingMovieRef.current.onAirItemId ? `onair:${draggingMovieRef.current.onAirItemId}` : String(draggingMovieRef.current.tmdbId))
                : e.dataTransfer?.getData?.('application/x-timebo-movie');
            const movie =
              draggingMovieRef.current
              || dayMovies.find((m) => (m.onAirItemId ? `onair:${m.onAirItemId}` : String(m.tmdbId)) === movieKey)
              || null;

            draggingBookRef.current = null;
            draggingTvRef.current = null;
            draggingMovieRef.current = null;
            setBookDropPreview(null);
            if (!book && !tvShow && !movie) return;
            e.preventDefault();
            const blocksEl = e.currentTarget.querySelector('.blocks');
            if (!blocksEl) return;
            const rect = blocksEl.getBoundingClientRect();
            const liveRowH = rect.height > 0 ? rect.height / hours.length : fit.rowH;
            const startMin = minutesFromPoint(e.clientX, e.clientY, rect, doc.startHour, doc.endHour, liveRowH);
            if (book) {
              placeBookOnGrid(book, startMin);
            } else if (tvShow) {
              scheduleTvShowOnGrid(tvShow, startMin);
            } else if (movie) {
              scheduleMovieOnGrid(movie, startMin);
            }
          }}
        >
          {hours.map((h) => {
            const rowStart = h * 60;
            const rowEnd = (h + 1) * 60;
            const hasBreakWarn = wellbeingReport.issues.some(
              (iss) => iss.fixKind === 'break' && iss.endMin > rowStart && iss.startMin < rowEnd,
            );
            const hasSnackWarn = wellbeingReport.issues.some(
              (iss) => iss.fixKind === 'snack' && iss.endMin > rowStart && iss.startMin < rowEnd,
            );
            const isNowHour = showNowSlider && h === nowHour;
            const hourWarnClass = hasBreakWarn
              ? ' grid__hour--warn-break'
              : hasSnackWarn
                ? ' grid__hour--warn-snack'
                : '';
            return (
              <div className="grid__row" key={h}>
                <div className={`grid__hour${hourWarnClass}${isNowHour ? ' grid__hour--now' : ''}`}>
                  {String(h).padStart(2, '0')}
                </div>
                <div className="grid__cells">
                  {[1, 3, 5, 7].map((n) => (
                    <div key={`h${n}`} className="col col--half" style={{ left: `${(n / 8) * 100}%` }} />
                  ))}
                  {[1, 2, 3].map((n) => (
                    <div key={`c${n}`} className="col" style={{ left: `${(n / 4) * 100}%` }} />
                  ))}
                </div>
              </div>
            );
          })}

          <div className={`blocks${selectedId ? ' blocks--has-selection' : ''}`}>
            {wellbeingReport.issues.flatMap((iss) =>
              hours
                .filter((h) => iss.endMin > h * 60 && iss.startMin < (h + 1) * 60)
                .map((h) => {
                  const rowIndex = h - doc.startHour;
                  const s0 = Math.max(h * 60, iss.startMin);
                  const s1 = Math.min((h + 1) * 60, iss.endMin);
                  const leftPct = ((s0 - h * 60) / 60) * 100;
                  const widthPct = ((s1 - s0) / 60) * 100;
                  return (
                    <div
                      key={`wb-${iss.id}-${h}`}
                      className={`wellbeing-span wellbeing-span--${iss.fixKind}${hoveredWellbeingIssueId === iss.id ? ' is-hovered' : ''} no-print`}
                      style={{
                        top: `calc(var(--row-h) * ${rowIndex})`,
                        height: 'var(--row-h)',
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                      }}
                    />
                  );
                }),
            )}
            {doc.blocks.map((b) => (
              <BlockView
                key={b.id}
                block={b}
                segments={segsByBlock.get(b.id) ?? []}
                startHour={doc.startHour}
                endHour={doc.endHour}
                rowH={fit.rowH}
                refNumber={refMap.get(b.id)}
              />
            ))}
            {activePreview && layoutDay(
              [{
                id: '__preview__',
                label: '',
                startMin: activePreview.startMin,
                endMin: activePreview.startMin + activePreview.durMin,
                color: '',
                source: 'manual',
              }],
              doc.startHour,
              doc.endHour,
            ).map((s, i) => (
              <div
                key={`pv${i}`}
                className="block block--preview"
                style={{
                  position: 'absolute',
                  top: `calc(var(--row-h) * ${s.rowIndex} + 1.5px)`,
                  height: 'calc(var(--row-h) - 3px)',
                  left: `calc(${s.leftPct}% + 1.5px)`,
                  width: `calc(${s.widthPct}% - 3px)`,
                }}
              />
            ))}
            {hoveredIssue && layoutDay(
              [{
                id: '__wb_fix__',
                label: '',
                startMin: hoveredIssue.suggestedStartMin,
                endMin: hoveredIssue.suggestedStartMin + hoveredIssue.suggestedDurationMin,
                color: '',
                source: 'manual',
              }],
              doc.startHour,
              doc.endHour,
            ).map((s, i) => (
              <div
                key={`wbfix${i}`}
                className={`block block--wellbeing-fix block--wellbeing-fix-${hoveredIssue.fixKind} no-print`}
                style={{
                  position: 'absolute',
                  top: `calc(var(--row-h) * ${s.rowIndex} + 1.5px)`,
                  height: 'calc(var(--row-h) - 3px)',
                  left: `calc(${s.leftPct}% + 1.5px)`,
                  width: `calc(${s.widthPct}% - 3px)`,
                }}
              />
            ))}
            {showNowSlider && (
              <div
                className="now-slider no-print"
                aria-label={t.currentTimeLabel(nowLabel)}
                title={t.currentTimeLabel(nowLabel)}
                style={{
                  top: `calc(var(--row-h) * ${nowRowIndex})`,
                  height: 'var(--row-h)',
                  left: `${nowLeftPct}%`,
                }}
              >
                <span className="now-slider__knob" />
              </div>
            )}
          </div>
        </div>

        <Legend entries={legendRows} barMm={fit.barMm} />
      </div>

      <TodoistSidebar onOpenSettings={onOpenSettings} />

      {mobileTab === 'media' && (
        <MobileSummaryPanel
          activeBooks={activeBooks}
          dayTvItems={dayTvItems}
          dayMovies={dayMovies}
          todayBdays={todayBdays}
          upcomingBirthdays={upcomingBirthdays}
          allDayEvents={allDayEvents}
          onOpenBooks={openBooks}
          onOpenTvShows={openTvShows}
          onOpenMovies={openMovies}
          onSwitchToDay={() => setMobileTab('day')}
        />
      )}

      {mobileTab === 'day' && (
        <button
          type="button"
          className="mobile-fab no-print"
          aria-label={t.mobileQuickAddFab}
          title={t.addBlockTitle}
          onClick={() => {
            const preferred = doc.date === todayISO()
              ? now.getHours() * 60 + now.getMinutes()
              : doc.startHour * 60;
            const slot = findNextFreeSlot(doc, 30, preferred);
            usePlanner.getState().openCreator({ startMin: slot, durationMin: 30, anchorRect: null });
          }}
        >
          <PlusIcon size={22} />
        </button>
      )}

      <MobileNav
        activeTab={mobileTab}
        onChangeTab={(nextTab) => {
          select(null);
          setMobileTab(nextTab);
        }}
        pendingTasksCount={pendingTodoistCount}
        mediaAlertDot={hasMediaAlert}
      />

      {!onOpenTvShows && localTvOpen && <TvShowsDialog onClose={() => setLocalTvOpen(false)} />}
      {!onOpenBooks && localBooksOpen && <BooksDialog onClose={() => setLocalBooksOpen(false)} />}
      {!onOpenMovies && localMoviesOpen && <MoviesDialog onClose={() => setLocalMoviesOpen(false)} />}
    </div>
  );
}
