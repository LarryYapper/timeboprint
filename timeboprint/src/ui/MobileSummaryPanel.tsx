import { useMemo, useState } from 'react';
import { addDaysISO } from '../../shared/date.ts';
import type {
  AllDayEvent,
  BirthdaySummary,
  BookConfig,
  DayMovieItem,
  DayTvShowItem,
} from '../../shared/types.ts';
import { cleanBirthdayName, formatGroupedBirthdays } from '../core/birthdays';
import { findNextFreeSlot } from '../core/reconcile';
import { defaultWakeUpMinutes, replanWakeUp } from '../core/replanWakeUp';
import { clamp, snapMinutes } from '../core/time';
import { formatMinHHMM } from '../core/wellbeing';
import { formatWeekdayDDMM, useT } from '../i18n';
import { todayISO, usePlanner } from '../store/usePlanner';
import { BookIcon, CalendarSyncIcon, FilmIcon, SunriseIcon, TodoistIcon, TvIcon } from './TaskIcons';

const STEP_MIN = 15;

function parseTimeInput(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return snapMinutes(hh * 60 + mm, STEP_MIN);
}

export function MobileSummaryPanel({
  activeBooks,
  dayTvItems,
  dayMovies,
  todayBdays,
  upcomingBirthdays,
  allDayEvents,
  onOpenBooks,
  onOpenTvShows,
  onOpenMovies,
  onSwitchToDay,
}: {
  activeBooks: BookConfig[];
  dayTvItems: DayTvShowItem[];
  dayMovies: DayMovieItem[];
  todayBdays: string[];
  upcomingBirthdays: BirthdaySummary;
  allDayEvents: AllDayEvent[];
  onOpenBooks: () => void;
  onOpenTvShows: () => void;
  onOpenMovies: () => void;
  onSwitchToDay: () => void;
}) {
  const { lang, t } = useT();
  const doc = usePlanner((s) => s.doc);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const calendarSyncing = usePlanner((s) => s.calendarSyncing);
  const todoistSyncing = usePlanner((s) => s.todoistSyncing);
  const syncCalendar = usePlanner((s) => s.syncCalendar);
  const syncTodoist = usePlanner((s) => s.syncTodoist);
  const placeBookOnGrid = usePlanner((s) => s.placeBookOnGrid);
  const scheduleTvShowOnGrid = usePlanner((s) => s.scheduleTvShowOnGrid);
  const scheduleMovieOnGrid = usePlanner((s) => s.scheduleMovieOnGrid);
  const replanFromWakeUp = usePlanner((s) => s.replanFromWakeUp);

  const dayStart = doc ? doc.startHour * 60 : 0;
  const dayEnd = doc ? (doc.endHour + 1) * 60 : 1440;
  const maxWake = Math.max(dayStart, dayEnd - 30);

  const [wakeMin, setWakeMin] = useState(() => clamp(defaultWakeUpMinutes(), dayStart, maxWake));

  const isToday = doc?.date === todayISO();
  const wakePreview = useMemo(
    () => (isToday && doc ? replanWakeUp(doc, wakeMin) : null),
    [isToday, doc, wakeMin],
  );

  if (!doc) return null;

  const hasBirthdays =
    todayBdays.length > 0
    || upcomingBirthdays.nextWeek.length > 0
    || upcomingBirthdays.thisMonth.length > 0;
  const hasEventsOrBirthdays = hasBirthdays || allDayEvents.length > 0;
  const hasWatchItems = dayTvItems.length > 0 || dayMovies.length > 0;

  function stepWake(deltaMin: number) {
    setWakeMin((cur) => clamp(snapMinutes(cur + deltaMin, STEP_MIN), dayStart, maxWake));
  }

  function handleScheduleBook(book: BookConfig) {
    if (!doc) return;
    const now = new Date();
    const nowMin = doc.date === todayISO() ? now.getHours() * 60 + now.getMinutes() : doc.startHour * 60;
    const slot = findNextFreeSlot(doc, 15, nowMin);
    placeBookOnGrid(book, slot);
    onSwitchToDay();
  }

  return (
    <section className="mobile-summary no-print" aria-label={t.mobileTabMediaFull}>
      <div className="mobile-summary__header">
        <h2 className="mobile-summary__heading">{t.mobileTabMediaFull}</h2>
        <div className="mobile-summary__quick-launch">
          <button type="button" className="btn btn--sm mobile-summary__pill-btn" onClick={onOpenBooks}>
            <BookIcon /> {t.toolbarBooksBtn}
          </button>
          <button type="button" className="btn btn--sm mobile-summary__pill-btn" onClick={onOpenTvShows}>
            <TvIcon /> {t.toolbarTvBtn}
          </button>
          <button type="button" className="btn btn--sm mobile-summary__pill-btn" onClick={onOpenMovies}>
            <FilmIcon /> {t.toolbarMoviesBtn}
          </button>
        </div>
      </div>

      {/* Wake-up Replan Card (Today only) */}
      {isToday && wakePreview && (
        <div className="mobile-card">
          <div className="mobile-card__head">
            <span className="mobile-card__title">
              <SunriseIcon /> {t.wakeUpTitle}
            </span>
          </div>
          <div className="wakeup-pop__time-row">
            <label className="wakeup-pop__time-label" htmlFor="mobile-wakeup-time">
              {t.wakeUpTimeLabel}
            </label>
            <div className="wakeup-pop__stepper">
              <button
                type="button"
                className="btn mobile-step-btn"
                onClick={() => stepWake(-STEP_MIN)}
                disabled={wakeMin <= dayStart}
              >
                -15m
              </button>
              <input
                id="mobile-wakeup-time"
                type="time"
                step={900}
                className="wakeup-pop__time-input mobile-time-input"
                aria-label={t.wakeUpTimeLabel}
                value={formatMinHHMM(wakeMin)}
                onChange={(e) => {
                  const parsed = parseTimeInput(e.target.value);
                  if (parsed != null) setWakeMin(clamp(parsed, dayStart, maxWake));
                }}
              />
              <button
                type="button"
                className="btn mobile-step-btn"
                onClick={() => stepWake(STEP_MIN)}
                disabled={wakeMin >= maxWake}
              >
                +15m
              </button>
            </div>
          </div>

          {wakePreview.changes.length === 0 ? (
            <div className="wakeup-pop__empty">{t.wakeUpNoChanges}</div>
          ) : (
            <div className="wakeup-list">
              {wakePreview.changes.map((c) => (
                <div
                  key={c.blockId}
                  className={`wakeup-item${c.overflowed ? ' is-overflow' : ''}`}
                >
                  <div className="wakeup-item__name">
                    <span className="wakeup-item__label">{c.label}</span>
                    {c.halved && <span className="wakeup-tag">{t.wakeUpHalvedTag}</span>}
                  </div>
                  <div className="wakeup-item__times">
                    <span className="wakeup-item__old">
                      {formatMinHHMM(c.oldStartMin)}–{formatMinHHMM(c.oldEndMin)}
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="wakeup-item__new">
                      {formatMinHHMM(c.newStartMin)}–{formatMinHHMM(c.newEndMin)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {wakePreview.overflowed.length > 0 && (
            <div className="wakeup-pop__note wakeup-pop__note--warn">
              {t.wakeUpOverflowNote(wakePreview.overflowed.length)}
            </div>
          )}

          <div className="mobile-card__actions">
            <button
              type="button"
              className="btn btn--primary mobile-action-btn"
              disabled={wakePreview.changes.length === 0}
              onClick={() => {
                replanFromWakeUp(wakeMin);
                onSwitchToDay();
              }}
            >
              {t.wakeUpConfirmBtn}
            </button>
          </div>
        </div>
      )}

      {/* Currently Reading Books */}
      <div className="mobile-card">
        <div className="mobile-card__head">
          <span className="mobile-card__title">{t.mobileBooksHeading}</span>
          <button type="button" className="btn btn--sm btn--ghost" onClick={onOpenBooks}>
            {t.mobileBooksManage}
          </button>
        </div>
        {activeBooks.length === 0 ? (
          <div className="mobile-card__empty">
            <button type="button" className="btn btn--sm" onClick={onOpenBooks}>
              {t.bookAddCornerBtn}
            </button>
          </div>
        ) : (
          <div className="mobile-media-list">
            {activeBooks.map((book) => (
              <div
                key={book.id}
                className="mobile-media-row"
                style={{ borderLeftColor: book.dominantColor }}
              >
                <div className="mobile-media-row__poster">
                  {book.coverUrl ? (
                    <img src={book.coverUrl} alt={book.title} />
                  ) : (
                    <span
                      className="mobile-media-row__fallback"
                      style={{ background: book.dominantColor, color: '#ffffff' }}
                    >
                      {book.title.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="mobile-media-row__info">
                  <div className="mobile-media-row__title">{book.title}</div>
                  {book.author && <div className="mobile-media-row__sub">{book.author}</div>}
                </div>
                <button
                  type="button"
                  className="btn btn--sm mobile-media-row__cta"
                  onClick={() => handleScheduleBook(book)}
                >
                  {t.mobileBooksSchedule15m}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Today's TV Shows & Movies */}
      <div className="mobile-card">
        <div className="mobile-card__head">
          <span className="mobile-card__title">{t.mobileWatchHeading}</span>
          <div className="mobile-card__head-actions">
            <button type="button" className="btn btn--sm btn--ghost" onClick={onOpenTvShows}>
              {t.mobileTvManage}
            </button>
            <button type="button" className="btn btn--sm btn--ghost" onClick={onOpenMovies}>
              {t.mobileMoviesManage}
            </button>
          </div>
        </div>
        {!hasWatchItems ? (
          <div className="mobile-card__empty">
            <button type="button" className="btn btn--sm" onClick={onOpenTvShows}>
              {t.tvAddCornerBtn}
            </button>
            <button type="button" className="btn btn--sm" onClick={onOpenMovies}>
              {t.movieAddCornerBtn}
            </button>
          </div>
        ) : (
          <div className="mobile-media-list">
            {dayTvItems.map((item) => {
              const tod = item.preferredTimeOfDay ?? 'evening';
              const tvSourceId =
                (item.slotCountOnDay ?? 1) > 1 ? `tv:${item.showId}:${tod}` : `tv:${item.showId}`;
              const alreadyOnGrid = doc.blocks.some((b) => b.sourceId === tvSourceId);
              return (
                <div
                  key={`${item.showId}:${tod}`}
                  className={`mobile-media-row${item.mode === 'airing' ? ' mobile-media-row--airing' : ''}`}
                >
                  <div className="mobile-media-row__poster">
                    {item.posterUrl ? (
                      <img src={item.posterUrl} alt={item.name} />
                    ) : (
                      <span className="mobile-media-row__fallback">{item.name.slice(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="mobile-media-row__info">
                    <div className="mobile-media-row__title">{item.name}</div>
                    <div className="mobile-media-row__sub">
                      {item.episodeCode ? `${item.episodeCode} · ` : ''}
                      {item.runtimeMin} {t.tvRuntimeShort}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn--sm mobile-media-row__cta${alreadyOnGrid ? '' : ' btn--primary'}`}
                    onClick={() => {
                      scheduleTvShowOnGrid(item);
                      onSwitchToDay();
                    }}
                  >
                    {alreadyOnGrid ? '✓' : '+'}
                  </button>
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
                <div key={`movie:${movieKey}`} className="mobile-media-row">
                  <div className="mobile-media-row__poster">
                    {posterSrc ? (
                      <img src={posterSrc} alt={movie.title} />
                    ) : (
                      <span className="mobile-media-row__fallback">{movie.title.slice(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="mobile-media-row__info">
                    <div className="mobile-media-row__title">{movie.title}</div>
                    <div className="mobile-media-row__sub">
                      {movie.releaseYear ? `${movie.releaseYear} · ` : ''}
                      {movie.runtimeMin} {t.tvRuntimeShort}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn--sm mobile-media-row__cta${alreadyOnGrid ? '' : ' btn--primary'}`}
                    onClick={() => {
                      scheduleMovieOnGrid(movie);
                      onSwitchToDay();
                    }}
                  >
                    {alreadyOnGrid ? '✓' : '+'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Birthdays & All-Day Events */}
      {hasEventsOrBirthdays && (
        <div className="mobile-card">
          <div className="mobile-card__head">
            <span className="mobile-card__title">{t.mobileUpcomingHeading}</span>
          </div>
          {allDayEvents.length > 0 && (
            <div className="page__allday" style={{ marginBottom: hasBirthdays ? 8 : 0 }}>
              {allDayEvents.map((ev) => (
                <span
                  key={ev.id}
                  className="page__allday-chip"
                  style={{ borderLeftColor: ev.color || 'var(--accent)' }}
                >
                  {ev.summary}
                </span>
              ))}
            </div>
          )}
          {hasBirthdays && (
            <div className="page__birthdays">
              {todayBdays.length > 0 && (
                <div className="page__bday-row page__bday-row--today">
                  <span className="page__bday-badge">{t.bdayTodayBadge}</span>
                  <span className="page__bday-names">
                    {todayBdays.map(cleanBirthdayName).filter(Boolean).join(', ')}
                  </span>
                </div>
              )}
              {upcomingBirthdays.nextWeek.length > 0 && (() => {
                const isTomorrowBday =
                  upcomingBirthdays.nextWeek.length === 1
                  && upcomingBirthdays.nextWeek[0].date === addDaysISO(doc.date, 1);
                return (
                  <div className="page__bday-row page__bday-row--week">
                    <span className={`page__bday-label page__bday-label--week${isTomorrowBday ? ' page__bday-label--tomorrow' : ''}`}>
                      {isTomorrowBday ? t.tomorrow : t.bdayThisWeek}
                    </span>
                    <span className="page__bday-list">
                      {formatGroupedBirthdays(upcomingBirthdays.nextWeek, (d) => formatWeekdayDDMM(d, lang))}
                    </span>
                  </div>
                );
              })()}
              {upcomingBirthdays.thisMonth.length > 0 && (
                <div className="page__bday-row page__bday-row--month">
                  <span className="page__bday-label">{t.bdayThisMonth}</span>
                  <span className="page__bday-list">
                    {formatGroupedBirthdays(upcomingBirthdays.thisMonth, (d) => formatWeekdayDDMM(d, lang))}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Quick Manual Sync Row for Mobile */}
      {(secretsStatus.googleConnected || secretsStatus.hasTodoistToken) && (
        <div className="mobile-summary__sync-row">
          {secretsStatus.googleConnected && (
            <button
              type="button"
              className="btn mobile-sync-btn"
              disabled={calendarSyncing}
              onClick={() => void syncCalendar()}
            >
              <CalendarSyncIcon />
              <span>{calendarSyncing ? t.calSyncing : t.refreshGcal}</span>
            </button>
          )}
          {secretsStatus.hasTodoistToken && (
            <button
              type="button"
              className="btn mobile-sync-btn"
              disabled={todoistSyncing}
              onClick={() => void syncTodoist()}
            >
              <TodoistIcon />
              <span>{todoistSyncing ? t.todoistSyncing : t.refreshTodoist}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
