import { nanoid } from 'nanoid';
import { useEffect, useState } from 'react';
import type {
  AppLanguage,
  DayMovieItem,
  MovieConfig,
  TmdbMovieSearchResultDTO,
} from '../../shared/types.ts';

const EMPTY_WATCHLIST: MovieConfig[] = [];
const EMPTY_DAY_MOVIES: DayMovieItem[] = [];
import { api } from '../api/client';
import { formatDurationHuman } from '../core/wellbeing';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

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
  const hasTmdbKey = usePlanner((s) => Boolean(s.secretsStatus.hasTmdbKey));
  const titleLang: AppLanguage = usePlanner((s) =>
    s.settings.tvTitleLanguage === 'cs' ? 'cs' : 'en',
  );
  const watchlist = usePlanner((s) => s.settings.movieWatchlist ?? EMPTY_WATCHLIST);
  const dayMovies = usePlanner((s) => s.doc?.movies ?? EMPTY_DAY_MOVIES);
  const updateSettings = usePlanner((s) => s.updateSettings);
  const scheduleMovieOnGrid = usePlanner((s) => s.scheduleMovieOnGrid);
  const removeDayMovie = usePlanner((s) => s.removeDayMovie);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<TmdbMovieSearchResultDTO[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [busyTmdbId, setBusyTmdbId] = useState<number | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const q = query.trim();
    if (!hasTmdbKey || q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      void api
        .searchTmdbMovies(q, titleLang)
        .then((res) => {
          if (!cancelled) {
            setResults(res.results);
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
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, hasTmdbKey, titleLang]);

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

  const trimmedQuery = query.trim();
  const activeResults = hasTmdbKey && trimmedQuery.length >= 2 ? results : [];
  const activeSearching = hasTmdbKey && trimmedQuery.length >= 2 && searching;
  const activeSearchError = hasTmdbKey && trimmedQuery.length >= 2 ? searchError : null;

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
          <h3>{t.movieDialogTitle}</h3>
          <div className="tv-head-controls">
            <button type="button" className="btn btn--sm" onClick={onClose}>
              {t.close}
            </button>
          </div>
        </div>

        {dayMovies.length > 0 && (
          <div className="movie-today-box">
            <div className="movie-section-title">{t.movieTodayHeading}</div>
            <div className="movie-today-list">
              {dayMovies.map((m) => (
                <div key={m.tmdbId} className="movie-today-chip">
                  {m.posterPath ? (
                    <img
                      className="tv-thumb"
                      src={`/api/tmdb/poster?path=${encodeURIComponent(m.posterPath)}`}
                      alt={m.title}
                    />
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
                    onClick={() => removeDayMovie(m.tmdbId)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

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
                  setResults([]);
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
              && activeResults.length === 0
              && !activeSearchError && (
                <div className="dialog__hint">{t.movieNoResults}</div>
            )}
            {activeResults.length > 0 && (
              <div className="tv-search__results">
                {activeResults.map((r) => {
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
      </div>
    </div>
  );
}
