import { nanoid } from 'nanoid';
import { useCallback, useEffect, useState } from 'react';
import type {
  AppLanguage,
  DayMovieItem,
  MovieConfig,
  OnAirMovieItem,
  TmdbMovieSearchResultDTO,
} from '../../shared/types.ts';
import { api } from '../api/client';
import { formatDurationHuman } from '../core/wellbeing';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

const EMPTY_WATCHLIST: MovieConfig[] = [];
const EMPTY_DAY_MOVIES: DayMovieItem[] = [];

function displayMovieTitle(
  m: Pick<MovieConfig, 'title' | 'titleEn' | 'titleCs' | 'originalTitle'>,
  titleLang: AppLanguage,
): string {
  if (titleLang === 'cs') {
    return m.titleCs || m.title || m.titleEn || m.originalTitle || '';
  }
  return m.titleEn || m.title || m.originalTitle || m.titleCs || '';
}

export function MoviesDialog({ onClose }: { onClose: () => void }) {
  const { lang, t } = useT();
  const onAirConnected = usePlanner((s) => Boolean(s.secretsStatus.onAirConnected));
  const hasTmdbKey = usePlanner((s) => Boolean(s.secretsStatus.hasTmdbKey));
  const activeDate = usePlanner((s) => s.doc?.date ?? '');
  const titleLang: AppLanguage = usePlanner((s) =>
    s.settings.tvTitleLanguage === 'cs' ? 'cs' : 'en',
  );
  const watchlist = usePlanner((s) => s.settings.movieWatchlist ?? EMPTY_WATCHLIST);
  const dayMovies = usePlanner((s) => s.doc?.movies ?? EMPTY_DAY_MOVIES);
  const updateSettings = usePlanner((s) => s.updateSettings);
  const scheduleMovieOnGrid = usePlanner((s) => s.scheduleMovieOnGrid);
  const removeDayMovie = usePlanner((s) => s.removeDayMovie);

  // Shared search input
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // TMDB state (when On Air is not connected)
  const [tmdbResults, setTmdbResults] = useState<TmdbMovieSearchResultDTO[]>([]);
  const [busyTmdbId, setBusyTmdbId] = useState<number | null>(null);

  // On Air state (when On Air is connected)
  const [onAirLoading, setOnAirLoading] = useState(onAirConnected);
  const [onAirError, setOnAirError] = useState<string | null>(null);
  const [onAirWatchlist, setOnAirWatchlist] = useState<OnAirMovieItem[]>([]);
  const [onAirRecent, setOnAirRecent] = useState<OnAirMovieItem[]>([]);
  const [onAirSearchResults, setOnAirSearchResults] = useState<OnAirMovieItem[]>([]);
  const [busyOnAirId, setBusyOnAirId] = useState<string | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const loadOnAirMovies = useCallback(async () => {
    if (!onAirConnected) return;
    setOnAirLoading(true);
    setOnAirError(null);
    try {
      const res = await api.getOnAirMovies(activeDate);
      setOnAirWatchlist(res.watchlist ?? []);
      setOnAirRecent(res.recentlyAdded ?? []);
    } catch (err) {
      setOnAirError(err instanceof Error ? err.message : t.movieOnAirLoadError);
    } finally {
      setOnAirLoading(false);
    }
  }, [onAirConnected, activeDate, t.movieOnAirLoadError]);

  useEffect(() => {
    if (!onAirConnected) return;
    let cancelled = false;
    void api
      .getOnAirMovies(activeDate)
      .then((res) => {
        if (!cancelled) {
          setOnAirWatchlist(res.watchlist ?? []);
          setOnAirRecent(res.recentlyAdded ?? []);
          setOnAirError(null);
          setOnAirLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOnAirError(err instanceof Error ? err.message : t.movieOnAirLoadError);
          setOnAirLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onAirConnected, activeDate, t.movieOnAirLoadError]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    if (!onAirConnected && !hasTmdbKey) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      if (onAirConnected) {
        void api
          .searchOnAirMovies(q, activeDate)
          .then((res) => {
            if (!cancelled) {
              setOnAirSearchResults(res.results ?? []);
              setHasSearched(true);
              setSearching(false);
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setSearchError(err instanceof Error ? err.message : t.movieOnAirLoadError);
              setSearching(false);
            }
          });
      } else {
        void api
          .searchTmdbMovies(q, titleLang)
          .then((res) => {
            if (!cancelled) {
              setTmdbResults(res.results);
              setHasSearched(true);
              setSearching(false);
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setSearchError(err instanceof Error ? err.message : 'TMDB movie search failed.');
              setSearching(false);
            }
          });
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, onAirConnected, hasTmdbKey, titleLang, activeDate, t.movieOnAirLoadError]);

  async function resolveSearchMovieDetails(item: TmdbMovieSearchResultDTO): Promise<MovieConfig> {
    let runtimeMin = 120;
    let titleEn: string | undefined = item.originalTitle || item.title;
    let titleCs: string | undefined;
    let title = item.title;
    let posterPath = item.posterPath;
    let releaseYear = item.releaseYear;
    try {
      const { movie } = await api.getTmdbMovieDetails(item.tmdbId, titleLang);
      runtimeMin = movie.runtimeMin || 120;
      titleEn = movie.titleEn || titleEn;
      titleCs = movie.titleCs;
      title =
        titleLang === 'cs'
          ? titleCs || movie.title || titleEn || item.title
          : titleEn || movie.title || item.title;
      posterPath = movie.posterPath ?? posterPath;
      releaseYear = movie.releaseYear ?? releaseYear;
    } catch {
      // Fallback to search item metadata if details request fails
    }
    return {
      id: nanoid(8),
      tmdbId: item.tmdbId,
      title,
      ...(titleEn ? { titleEn } : {}),
      ...(titleCs ? { titleCs } : {}),
      ...(item.originalTitle && item.originalTitle !== title
        ? { originalTitle: item.originalTitle }
        : {}),
      releaseYear,
      posterPath,
      runtimeMin,
    };
  }

  async function handleScheduleSearchResult(item: TmdbMovieSearchResultDTO) {
    setBusyTmdbId(item.tmdbId);
    try {
      const details = await resolveSearchMovieDetails(item);
      scheduleMovieOnGrid({
        id: details.id,
        tmdbId: details.tmdbId,
        title: displayMovieTitle(details, titleLang),
        posterPath: details.posterPath,
        runtimeMin: details.runtimeMin,
        releaseYear: details.releaseYear,
      });
      onClose();
    } finally {
      setBusyTmdbId(null);
    }
  }

  async function handleAddWatchlist(item: TmdbMovieSearchResultDTO) {
    const existing = usePlanner.getState().settings.movieWatchlist ?? [];
    if (existing.some((m) => m.tmdbId === item.tmdbId)) return;
    setBusyTmdbId(item.tmdbId);
    try {
      const nextMovie = await resolveSearchMovieDetails(item);
      const current = usePlanner.getState().settings.movieWatchlist ?? [];
      if (!current.some((m) => m.tmdbId === nextMovie.tmdbId)) {
        await updateSettings({ movieWatchlist: [nextMovie, ...current] });
      }
    } finally {
      setBusyTmdbId(null);
    }
  }

  function handleScheduleWatchlistItem(movie: MovieConfig) {
    scheduleMovieOnGrid({
      id: movie.id,
      tmdbId: movie.tmdbId,
      title: displayMovieTitle(movie, titleLang),
      posterPath: movie.posterPath,
      runtimeMin: movie.runtimeMin,
      releaseYear: movie.releaseYear,
    });
    onClose();
  }

  function handleRemoveWatchlist(id: string) {
    const current = usePlanner.getState().settings.movieWatchlist ?? [];
    void updateSettings({
      movieWatchlist: current.filter((m) => m.id !== id),
    });
  }

  function handleScheduleOnAirMovie(movie: OnAirMovieItem) {
    scheduleMovieOnGrid({
      id: `onair:${movie.movieId}`,
      tmdbId: 0,
      title: movie.title,
      posterPath: null,
      posterUrl: movie.posterUrl,
      runtimeMin: movie.runtimeMin,
      releaseYear: movie.releaseYear,
      onAirItemId: movie.movieId,
    });
    if (activeDate) {
      void api.scheduleOnAirMovie(movie.movieId, activeDate).catch(() => {});
    }
    onClose();
  }

  async function handleToggleOnAirWatchlist(movie: OnAirMovieItem, nextInWatchlist: boolean) {
    setBusyOnAirId(movie.movieId);
    try {
      await api.setOnAirMovieWatchlist(movie.movieId, nextInWatchlist, activeDate);
      setOnAirWatchlist((prev) =>
        nextInWatchlist
          ? prev.some((m) => m.movieId === movie.movieId)
            ? prev
            : [{ ...movie, inWatchlist: true }, ...prev]
          : prev.filter((m) => m.movieId !== movie.movieId),
      );
      setOnAirRecent((prev) =>
        prev.map((m) => (m.movieId === movie.movieId ? { ...m, inWatchlist: nextInWatchlist } : m)),
      );
      setOnAirSearchResults((prev) =>
        prev.map((m) => (m.movieId === movie.movieId ? { ...m, inWatchlist: nextInWatchlist } : m)),
      );
    } catch (err) {
      setOnAirError(err instanceof Error ? err.message : t.movieOnAirLoadError);
    } finally {
      setBusyOnAirId(null);
    }
  }

  function handleRemoveTodayMovie(m: DayMovieItem) {
    removeDayMovie({ tmdbId: m.tmdbId, onAirItemId: m.onAirItemId });
    if (onAirConnected && m.onAirItemId && activeDate) {
      void api.unscheduleOnAirMovie(m.onAirItemId, activeDate).catch(() => {});
    }
  }

  const trimmedQuery = query.trim();
  const activeTmdbResults = !onAirConnected && hasTmdbKey && trimmedQuery.length >= 2 ? tmdbResults : [];
  const activeOnAirSearchResults = onAirConnected && trimmedQuery.length >= 2 ? onAirSearchResults : [];
  const activeSearching = (onAirConnected || hasTmdbKey) && trimmedQuery.length >= 2 && searching;
  const activeSearchError = (onAirConnected || hasTmdbKey) && trimmedQuery.length >= 2 ? searchError : null;

  const onAirWatchlistIds = new Set(onAirWatchlist.map((m) => m.movieId));
  const scheduledOnAirIds = new Set(dayMovies.map((m) => m.onAirItemId).filter(Boolean));

  return (
    <div
      className="dialog dialog--books no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.movieDialogTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog__card dialog__card--books">
        <div className="tv-head-row">
          <div className="movie-head-title-wrap">
            <h3>{t.movieDialogTitle}</h3>
            {onAirConnected && <span className="movie-onair-badge">{t.movieOnAirBadge}</span>}
          </div>
          <div className="tv-head-controls">
            {onAirConnected && (
              <button
                type="button"
                className="btn btn--sm"
                disabled={onAirLoading}
                onClick={() => void loadOnAirMovies()}
              >
                {t.movieOnAirRefreshBtn}
              </button>
            )}
            <button type="button" className="btn btn--sm" onClick={onClose}>
              {t.close}
            </button>
          </div>
        </div>

        {dayMovies.length > 0 && (
          <div className="movie-today-box">
            <div className="movie-section-title">{t.movieTodayHeading}</div>
            <div className="movie-today-list">
              {dayMovies.map((m) => {
                const thumbSrc =
                  m.posterUrl || (m.posterPath ? `/api/tmdb/poster?path=${encodeURIComponent(m.posterPath)}` : null);
                return (
                  <div key={m.id || m.onAirItemId || m.tmdbId} className="movie-today-chip">
                    {thumbSrc ? (
                      <img className="tv-thumb" src={thumbSrc} alt={m.title} />
                    ) : (
                      <div className="tv-thumb tv-thumb--empty">FM</div>
                    )}
                    <div className="movie-today-chip__meta">
                      <div className="movie-today-chip__title">{m.title}</div>
                      <div className="movie-today-chip__sub">
                        {[m.releaseYear, formatDurationHuman(m.runtimeMin, lang)]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn--icon btn--ghost btn--sm"
                      aria-label={t.movieRemoveTodayAria(m.title)}
                      onClick={() => handleRemoveTodayMovie(m)}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {onAirConnected ? (
          <>
            <div className="tv-search">
              <input
                className="input tv-search__input"
                aria-label={t.movieOnAirSearchPlaceholder}
                placeholder={t.movieOnAirSearchPlaceholder}
                value={query}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuery(next);
                  if (next.trim().length < 2) {
                    setOnAirSearchResults([]);
                    setHasSearched(false);
                    setSearching(false);
                    setSearchError(null);
                  }
                }}
              />
              {activeSearching && <div className="dialog__hint">{t.movieSearching}</div>}
              {activeSearchError && (
                <div
                  className="toolbar__banner toolbar__banner--error"
                  style={{ borderRadius: 4, marginTop: 6 }}
                >
                  <span>{activeSearchError}</span>
                </div>
              )}
              {!activeSearching
                && hasSearched
                && trimmedQuery.length >= 2
                && activeOnAirSearchResults.length === 0
                && !activeSearchError && (
                  <div className="dialog__hint">{t.movieNoResults}</div>
              )}
              {activeOnAirSearchResults.length > 0 && (
                <div className="tv-search__results">
                  {activeOnAirSearchResults.map((r) => {
                    const inList = r.inWatchlist || onAirWatchlistIds.has(r.movieId);
                    const isBusy = busyOnAirId === r.movieId;
                    return (
                      <div key={r.movieId} className="tv-search__row" style={{ cursor: 'default' }}>
                        {r.posterUrl ? (
                          <img className="tv-thumb" src={r.posterUrl} alt="" />
                        ) : (
                          <div className="tv-thumb tv-thumb--empty">FM</div>
                        )}
                        <div className="tv-search__meta">
                          <div className="tv-search__name">{r.title}</div>
                          <div className="tv-search__sub">
                            {[r.releaseYear, formatDurationHuman(r.runtimeMin, lang)]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn--sm btn--primary"
                          onClick={() => handleScheduleOnAirMovie(r)}
                        >
                          {t.movieScheduleTonightBtn}
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm"
                          disabled={isBusy}
                          onClick={() => void handleToggleOnAirWatchlist(r, !inList)}
                        >
                          {inList ? t.movieInWatchlistBtn : t.movieAddWatchlistBtn}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {onAirError && (
              <div
                className="toolbar__banner toolbar__banner--error"
                style={{ borderRadius: 4, marginBottom: 8 }}
              >
                <span>{onAirError}</span>
              </div>
            )}

            <div className="movie-sections-scroll">
              <div className="movie-watchlist-wrap">
                <div className="movie-section-title">
                  {t.movieWatchlistHeading}
                  {onAirWatchlist.length > 0 ? ` · ${onAirWatchlist.length}` : ''}
                </div>
                {onAirLoading && onAirWatchlist.length === 0 ? (
                  <div className="dialog__hint">{t.movieOnAirLoading}</div>
                ) : onAirWatchlist.length === 0 ? (
                  <div className="dialog__hint">{t.movieOnAirWatchlistEmpty}</div>
                ) : (
                  <div className="movie-watchlist">
                    {onAirWatchlist.map((movie) => {
                      const isToday = scheduledOnAirIds.has(movie.movieId);
                      const isBusy = busyOnAirId === movie.movieId;
                      return (
                        <div key={movie.movieId} className="movie-watch-card">
                          {movie.posterUrl ? (
                            <img
                              className="movie-watch-card__poster"
                              src={movie.posterUrl}
                              alt={movie.title}
                            />
                          ) : (
                            <div className="movie-watch-card__poster movie-watch-card__poster--empty">
                              FM
                            </div>
                          )}
                          <div className="movie-watch-card__body">
                            <div className="movie-watch-card__title" title={movie.title}>
                              {movie.title}
                            </div>
                            <div className="movie-watch-card__meta">
                              {[movie.releaseYear, formatDurationHuman(movie.runtimeMin, lang)]
                                .filter(Boolean)
                                .join(' · ')}
                              {isToday ? ` · ${t.movieOnAirScheduledTodayBadge}` : ''}
                            </div>
                            <div className="movie-watch-card__actions">
                              <button
                                type="button"
                                className="btn btn--sm btn--primary"
                                onClick={() => handleScheduleOnAirMovie(movie)}
                              >
                                {t.movieScheduleTonightBtn}
                              </button>
                              <button
                                type="button"
                                className="btn btn--icon btn--ghost btn--sm"
                                disabled={isBusy}
                                aria-label={t.movieRemoveWatchlistAria(movie.title)}
                                onClick={() => void handleToggleOnAirWatchlist(movie, false)}
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="movie-watchlist-wrap movie-recent-wrap">
                <div className="movie-section-title">
                  {t.movieOnAirRecentHeading}
                  {onAirRecent.length > 0 ? ` · ${onAirRecent.length}` : ''}
                </div>
                {onAirLoading && onAirRecent.length === 0 ? (
                  <div className="dialog__hint">{t.movieOnAirLoading}</div>
                ) : onAirRecent.length === 0 ? (
                  <div className="dialog__hint">{t.movieOnAirRecentEmpty}</div>
                ) : (
                  <div className="movie-watchlist">
                    {onAirRecent.map((movie) => {
                      const inList = movie.inWatchlist || onAirWatchlistIds.has(movie.movieId);
                      const isToday = scheduledOnAirIds.has(movie.movieId);
                      const isBusy = busyOnAirId === movie.movieId;
                      return (
                        <div key={movie.movieId} className="movie-watch-card">
                          {movie.posterUrl ? (
                            <img
                              className="movie-watch-card__poster"
                              src={movie.posterUrl}
                              alt={movie.title}
                            />
                          ) : (
                            <div className="movie-watch-card__poster movie-watch-card__poster--empty">
                              FM
                            </div>
                          )}
                          <div className="movie-watch-card__body">
                            <div className="movie-watch-card__title" title={movie.title}>
                              {movie.title}
                            </div>
                            <div className="movie-watch-card__meta">
                              {[movie.releaseYear, formatDurationHuman(movie.runtimeMin, lang)]
                                .filter(Boolean)
                                .join(' · ')}
                              {isToday ? ` · ${t.movieOnAirScheduledTodayBadge}` : ''}
                            </div>
                            <div className="movie-watch-card__actions">
                              <button
                                type="button"
                                className="btn btn--sm btn--primary"
                                onClick={() => handleScheduleOnAirMovie(movie)}
                              >
                                {t.movieScheduleTonightBtn}
                              </button>
                              <button
                                type="button"
                                className="btn btn--sm"
                                disabled={isBusy}
                                onClick={() => void handleToggleOnAirWatchlist(movie, !inList)}
                              >
                                {inList ? t.movieInWatchlistBtn : t.movieAddWatchlistBtn}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            {!hasTmdbKey ? (
              <div className="tv-key-box">
                <div className="dialog__hint">{t.movieTmdbMissingHint}</div>
              </div>
            ) : (
              <div className="tv-search">
                <input
                  className="input tv-search__input"
                  aria-label={t.movieSearchPlaceholder}
                  placeholder={t.movieSearchPlaceholder}
                  value={query}
                  onChange={(e) => {
                    const next = e.target.value;
                    setQuery(next);
                    if (next.trim().length < 2) {
                      setTmdbResults([]);
                      setHasSearched(false);
                      setSearching(false);
                      setSearchError(null);
                    }
                  }}
                />
                {activeSearching && <div className="dialog__hint">{t.movieSearching}</div>}
                {activeSearchError && (
                  <div
                    className="toolbar__banner toolbar__banner--error"
                    style={{ borderRadius: 4, marginTop: 6 }}
                  >
                    <span>{activeSearchError}</span>
                  </div>
                )}
                {!activeSearching
                  && hasSearched
                  && trimmedQuery.length >= 2
                  && activeTmdbResults.length === 0
                  && !activeSearchError && (
                    <div className="dialog__hint">{t.movieNoResults}</div>
                )}
                {activeTmdbResults.length > 0 && (
                  <div className="tv-search__results">
                    {activeTmdbResults.map((r) => {
                      const inWatchlist = watchlist.some((m) => m.tmdbId === r.tmdbId);
                      const isBusy = busyTmdbId === r.tmdbId;
                      return (
                        <div key={r.tmdbId} className="tv-search__row" style={{ cursor: 'default' }}>
                          {r.posterUrl ? (
                            <img className="tv-thumb" src={r.posterUrl} alt="" />
                          ) : (
                            <div className="tv-thumb tv-thumb--empty">FM</div>
                          )}
                          <div className="tv-search__meta">
                            <div className="tv-search__name">{r.title}</div>
                            <div className="tv-search__sub">
                              {[r.originalTitle !== r.title ? r.originalTitle : '', r.releaseYear]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn--sm btn--primary"
                            disabled={isBusy}
                            onClick={() => void handleScheduleSearchResult(r)}
                          >
                            {t.movieScheduleTonightBtn}
                          </button>
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={inWatchlist || isBusy}
                            onClick={() => void handleAddWatchlist(r)}
                          >
                            {inWatchlist ? t.movieInWatchlistBtn : t.movieAddWatchlistBtn}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="movie-watchlist-wrap">
              <div className="movie-section-title">{t.movieWatchlistHeading}</div>
              {watchlist.length === 0 ? (
                <div className="dialog__hint">{t.movieWatchlistEmpty}</div>
              ) : (
                <div className="movie-watchlist">
                  {watchlist.map((movie) => {
                    const displayTitle = displayMovieTitle(movie, titleLang);
                    return (
                      <div key={movie.id} className="movie-watch-card">
                        {movie.posterPath ? (
                          <img
                            className="movie-watch-card__poster"
                            src={`/api/tmdb/poster?path=${encodeURIComponent(movie.posterPath)}`}
                            alt={displayTitle}
                          />
                        ) : (
                          <div className="movie-watch-card__poster movie-watch-card__poster--empty">
                            FM
                          </div>
                        )}
                        <div className="movie-watch-card__body">
                          <div className="movie-watch-card__title" title={displayTitle}>
                            {displayTitle}
                          </div>
                          <div className="movie-watch-card__meta">
                            {[movie.releaseYear, formatDurationHuman(movie.runtimeMin, lang)]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                          <div className="movie-watch-card__actions">
                            <button
                              type="button"
                              className="btn btn--sm btn--primary"
                              onClick={() => handleScheduleWatchlistItem(movie)}
                            >
                              {t.movieScheduleTonightBtn}
                            </button>
                            <button
                              type="button"
                              className="btn btn--icon btn--ghost btn--sm"
                              aria-label={t.movieRemoveWatchlistAria(displayTitle)}
                              onClick={() => handleRemoveWatchlist(movie.id)}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
