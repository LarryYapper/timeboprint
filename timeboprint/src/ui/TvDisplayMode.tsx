import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDaysISO, posterUrlForPath } from '../../shared/date.ts';
import { buildTvNowState } from '../../shared/tvDisplay.ts';
import type { TvMediaItemDTO } from '../../shared/types.ts';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';
import './tvDisplayMode.css';

type SecondsDisplayMode = 'final_minute' | 'off' | 'always';
type DimMode = 'auto' | 'on' | 'off';

const STORAGE_KEY = 'timeboprint.tvDisplayPrefs.v1';

interface TvDisplayPrefs {
  secondsMode: SecondsDisplayMode;
  minimal: boolean;
  dimMode: DimMode;
}

const DEFAULT_PREFS: TvDisplayPrefs = {
  secondsMode: 'final_minute',
  minimal: false,
  dimMode: 'auto',
};

function loadPrefs(): TvDisplayPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<TvDisplayPrefs>;
    return {
      secondsMode:
        parsed.secondsMode === 'off' || parsed.secondsMode === 'always' || parsed.secondsMode === 'final_minute'
          ? parsed.secondsMode
          : DEFAULT_PREFS.secondsMode,
      minimal: Boolean(parsed.minimal),
      dimMode:
        parsed.dimMode === 'on' || parsed.dimMode === 'off' || parsed.dimMode === 'auto'
          ? parsed.dimMode
          : DEFAULT_PREFS.dimMode,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: TvDisplayPrefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function formatExactCountdown(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatCalmMinutes(totalSec: number): string {
  const totalMin = Math.max(1, Math.ceil(totalSec / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${totalMin} min`;
}

function formatDisplayCountdown(totalSec: number, mode: SecondsDisplayMode): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  if (mode === 'always') return formatExactCountdown(clamped);
  if (mode === 'final_minute') {
    return clamped <= 60 ? formatExactCountdown(clamped) : formatCalmMinutes(clamped);
  }
  if (clamped === 0) return '0 min';
  if (clamped < 60) return '< 1 min';
  return formatCalmMinutes(clamped);
}

function formatDurationMin(durationMin: number): string {
  const safe = Math.max(0, durationMin);
  const rounded = Math.round(safe);
  if (Math.abs(safe - rounded) < 0.05) return `${rounded} min`;
  return `${safe.toFixed(1).replace(/\.0$/, '')} min`;
}

function nextSecondsMode(mode: SecondsDisplayMode): SecondsDisplayMode {
  if (mode === 'final_minute') return 'off';
  if (mode === 'off') return 'always';
  return 'final_minute';
}

function nextDimMode(mode: DimMode): DimMode {
  if (mode === 'auto') return 'on';
  if (mode === 'on') return 'off';
  return 'auto';
}

function isDimmedAt(mode: DimMode, hour: number): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return hour >= 20 || hour < 7;
}

export function TvDisplayMode({ onClose }: { onClose: () => void }) {
  const { lang, t, locale } = useT();
  const isCzech = lang !== 'en';
  const doc = usePlanner((s) => s.doc);
  const settings = usePlanner((s) => s.settings);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const onAirByDate = usePlanner((s) => s.onAirByDate);
  const birthdays = usePlanner((s) => s.birthdays);
  const upcomingBirthdays = usePlanner((s) => s.upcomingBirthdays);
  const moveBlock = usePlanner((s) => s.move);

  const alignMediaBlockToNow = (blockId: string, durationMin: number) => {
    const cur = new Date();
    const curMin = cur.getHours() * 60 + cur.getMinutes();
    const snapped = Math.round(curMin / 7.5) * 7.5;
    const dur = Math.max(7.5, durationMin);
    moveBlock(blockId, { startMin: Math.min(snapped, 1440 - dur) });
  };

  const [now, setNow] = useState(() => new Date());
  const [prefs, setPrefs] = useState<TvDisplayPrefs>(() => loadPrefs());
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  );
  const isFullscreenRef = useRef(isFullscreen);
  useEffect(() => {
    isFullscreenRef.current = isFullscreen;
  }, [isFullscreen]);
  const [isLandscapeLocked, setIsLandscapeLocked] = useState(false);

  const toggleFullscreen = useCallback((forceValue?: boolean) => {
    const desktopBridge = (window as Window & {
      timeboDesktop?: { setFullscreen?: (enable: boolean) => void; toggleFullscreen?: () => void };
    }).timeboDesktop;
    if (desktopBridge?.setFullscreen) {
      const next = forceValue !== undefined ? forceValue : !isFullscreenRef.current;
      isFullscreenRef.current = next;
      setIsFullscreen(next);
      desktopBridge.setFullscreen(next);
      return;
    }
    const wantFs = forceValue !== undefined ? forceValue : !document.fullscreenElement;
    if (!wantFs) {
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    } else if (document.documentElement?.requestFullscreen) {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }, []);

  const setDeviceOrientation = (mode: 'landscape' | 'portrait' | 'auto') => {
    const bridge = (window as Window & {
      timeboAndroid?: { setOrientation?: (m: string) => void };
    }).timeboAndroid;
    if (bridge?.setOrientation) {
      bridge.setOrientation(mode);
      return;
    }
    const orientation = (screen as Screen & {
      orientation?: { lock?: (m: string) => Promise<void>; unlock?: () => void };
    }).orientation;
    if (mode === 'auto') {
      try {
        orientation?.unlock?.();
      } catch {
        // ignore
      }
    } else if (orientation?.lock) {
      void orientation.lock(mode).catch(() => {});
    }
  };

  // Restore automatic orientation when leaving TV Display Mode
  useEffect(() => {
    return () => {
      setDeviceOrientation('auto');
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(id);
  }, []);

  // Keep screen awake via Screen Wake Lock API when supported
  useEffect(() => {
    let wakeLock: { release?: () => Promise<void> } | null = null;
    let active = true;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    };
    const acquire = async () => {
      if (!active || !nav.wakeLock) return;
      try {
        wakeLock = await nav.wakeLock.request('screen');
      } catch {
        // ignore if denied or unsupported
      }
    };
    void acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      void wakeLock?.release?.();
    };
  }, []);

  // Track fullscreen changes (browser + Windows WebView2 bridge) + keyboard shortcuts
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const webview = (window as Window & {
      chrome?: {
        webview?: {
          addEventListener?: (type: string, fn: (ev: { data?: unknown }) => void) => void;
          removeEventListener?: (type: string, fn: (ev: { data?: unknown }) => void) => void;
        };
      };
    }).chrome?.webview;
    const onDesktopMsg = (ev: { data?: unknown }) => {
      const data = ev.data as { type?: string; payload?: { isFullscreen?: boolean } } | undefined;
      if (data?.type === 'fullscreen-change' && typeof data.payload?.isFullscreen === 'boolean') {
        setIsFullscreen(data.payload.isFullscreen);
      }
    };
    webview?.addEventListener?.('message', onDesktopMsg);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        toggleFullscreen(false);
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'm') {
        e.preventDefault();
        setPrefs((p) => {
          const next = { ...p, minimal: !p.minimal };
          savePrefs(next);
          return next;
        });
      } else if (k === 's') {
        e.preventDefault();
        setPrefs((p) => {
          const next = { ...p, secondsMode: nextSecondsMode(p.secondsMode) };
          savePrefs(next);
          return next;
        });
      } else if (k === 'd') {
        e.preventDefault();
        setPrefs((p) => {
          const next = { ...p, dimMode: nextDimMode(p.dimMode) };
          savePrefs(next);
          return next;
        });
      } else if (k === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    return () => {
      webview?.removeEventListener?.('message', onDesktopMsg);
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, toggleFullscreen]);

  const updatePrefs = (updater: (prev: TvDisplayPrefs) => TvDisplayPrefs) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePrefs(next);
      return next;
    });
  };

  const nowSecOfDay = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

  const tvState = useMemo(() => {
    if (!doc) return null;
    const onAir = onAirByDate[doc.date];
    const extraMedia: TvMediaItemDTO[] = [];
    if (onAir) {
      for (const s of onAir.shows ?? []) {
        if (s.posterUrl) {
          extraMedia.push({ id: `tv:${s.showId}`, kind: 'tv', title: s.name, coverUrl: s.posterUrl });
        }
      }
      for (const m of onAir.movies ?? []) {
        const cover = m.posterUrl || posterUrlForPath(m.posterPath);
        if (cover) {
          extraMedia.push({ id: `movie:${m.id}`, kind: 'movie', title: m.title, coverUrl: cover });
        }
      }
    }
    const tomorrowISO = addDaysISO(doc.date, 1);
    const bdayToday = upcomingBirthdays.today.length > 0 ? upcomingBirthdays.today : birthdays;
    const bdayTomorrow = upcomingBirthdays.nextWeek
      .filter((b) => b.date === tomorrowISO)
      .map((b) => b.name);

    return buildTvNowState(doc, settings, nowSecOfDay, now.toISOString(), {
      extraMedia,
      hasResolvedMedia: Boolean(onAir) || Boolean(secretsStatus.onAirConnected),
      birthdays: { today: bdayToday, tomorrow: bdayTomorrow },
      jellyfinBaseUrl: secretsStatus.onAirServerUrl || secretsStatus.onAirRemoteUrl || undefined,
    });
  }, [doc, settings, nowSecOfDay, now, onAirByDate, secretsStatus.onAirConnected, secretsStatus.onAirServerUrl, secretsStatus.onAirRemoteUrl, birthdays, upcomingBirthdays]);

  if (!doc || !tvState) return null;

  const isDimmed = isDimmedAt(prefs.dimMode, now.getHours());
  const current = tvState.currentBlock;
  const concurrentNow = tvState.concurrentBlocks ?? [];
  const next = tvState.nextBlock;
  const nextConcurrent = tvState.nextConcurrent ?? [];
  const upcomingAfterNext = next
    ? tvState.upcomingBlocks.filter((b) => !(b.id === next.id && b.startMin === next.startMin))
    : tvState.upcomingBlocks;

  const activeColor = current?.color || '#e05a47';
  const pct = Math.round((current?.progress ?? 0) * 100);
  const isFinalThreeMinutes = current !== null && tvState.remainingSec > 0 && tvState.remainingSec <= 180;

  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const ss = `:${String(now.getSeconds()).padStart(2, '0')}`;
  const dateLabel = now
    .toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'long' })
    .replace(/^./, (c) => c.toUpperCase());

  const secondsBadge =
    prefs.secondsMode === 'off'
      ? (isCzech ? 'Sekundy: Vyp' : 'Sec: Off')
      : prefs.secondsMode === 'always'
        ? (isCzech ? 'Sekundy: Vždy' : 'Sec: Always')
        : (isCzech ? 'Sekundy: Posl. min' : 'Sec: Last min');

  const dimBadge =
    prefs.dimMode === 'auto'
      ? (isCzech ? 'Jas: Auto' : 'Dim: Auto')
      : prefs.dimMode === 'on'
        ? (isCzech ? 'Jas: Ztlumený' : 'Dim: On')
        : (isCzech ? 'Jas: Plný' : 'Dim: Off');

  const canFullscreen =
    typeof window !== 'undefined'
    && (Boolean((window as Window & { timeboDesktop?: { setFullscreen?: (e: boolean) => void } }).timeboDesktop?.setFullscreen)
      || (typeof document !== 'undefined' && Boolean(document.documentElement?.requestFullscreen)));
  const canRotate =
    typeof window !== 'undefined'
    && (Boolean((window as Window & { timeboAndroid?: { setOrientation?: (m: string) => void } }).timeboAndroid?.setOrientation)
      || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));

  const todayBirthdays = tvState.birthdays.today;
  const tomorrowBirthdays = tvState.birthdays.tomorrow;
  const hasBirthdays = todayBirthdays.length > 0 || tomorrowBirthdays.length > 0;

  return (
    <div
      className={`tv-mode no-print${isDimmed ? ' tv-mode--dim' : ''}${prefs.minimal ? ' tv-mode--minimal' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t.tvDisplayModeTitle}
      style={{ '--tv-accent': activeColor } as React.CSSProperties}
    >
      {current && <div className="tv-mode__wash" aria-hidden="true" />}

      <div className="tv-mode__frame">
        {/* Zone 1: Top Utility Strip */}
        <header className="tv-mode__top">
          <div className="tv-mode__brand">
            <span className="tv-mode__mark" aria-hidden="true">
              <span className="tv-mode__mark-b1" />
              <span className="tv-mode__mark-b2" />
              <span className="tv-mode__mark-b3" />
              <span className="tv-mode__mark-b4" />
            </span>
            {!prefs.minimal && <span className="tv-mode__wordmark">TIMEBOPRINT</span>}
            <span className="tv-mode__live-dot" aria-hidden="true" />
          </div>

          <div className="tv-mode__top-right">
            {!prefs.minimal && todayBirthdays.length > 0 && (
              <span className="tv-mode__bday-pill">
                🎂 {todayBirthdays.slice(0, 2).join(', ')}
                {todayBirthdays.length > 2 ? ` +${todayBirthdays.length - 2}` : ''}
              </span>
            )}

            <div className="tv-mode__controls">
              <button
                type="button"
                className="tv-mode__ctrl"
                onClick={() => updatePrefs((p) => ({ ...p, secondsMode: nextSecondsMode(p.secondsMode) }))}
                title="S"
              >
                {secondsBadge}
              </button>
              <button
                type="button"
                className={`tv-mode__ctrl${prefs.minimal ? ' is-on' : ''}`}
                onClick={() => updatePrefs((p) => ({ ...p, minimal: !p.minimal }))}
                title="M"
              >
                {prefs.minimal ? (isCzech ? 'Minimal' : 'Minimal') : (isCzech ? 'Standard' : 'Standard')}
              </button>
              <button
                type="button"
                className={`tv-mode__ctrl${isDimmed ? ' is-on' : ''}`}
                onClick={() => updatePrefs((p) => ({ ...p, dimMode: nextDimMode(p.dimMode) }))}
                title="D"
              >
                {dimBadge}
              </button>
              {canRotate && (
                <button
                  type="button"
                  className={`tv-mode__ctrl${isLandscapeLocked ? ' is-on' : ''}`}
                  onClick={() => {
                    const next = !isLandscapeLocked;
                    setIsLandscapeLocked(next);
                    setDeviceOrientation(next ? 'landscape' : 'auto');
                  }}
                  title={isCzech ? 'Otočit obrazovku' : 'Rotate screen'}
                >
                  ↻ {isLandscapeLocked ? (isCzech ? 'Na výšku' : 'Portrait') : (isCzech ? 'Na šířku' : 'Landscape')}
                </button>
              )}
              {canFullscreen && (
                <button
                  type="button"
                  className="tv-mode__ctrl tv-mode__ctrl--desktop"
                  onClick={() => toggleFullscreen()}
                  title="F"
                >
                  {isFullscreen ? (isCzech ? 'Okno' : 'Exit FS') : (isCzech ? 'Celá obr.' : 'Fullscreen')}
                </button>
              )}
              <button
                type="button"
                className="tv-mode__ctrl tv-mode__ctrl--close"
                aria-label={t.tvDisplayModeExit}
                title={`${t.tvDisplayModeExit} (Esc)`}
                onClick={() => {
                  toggleFullscreen(false);
                  onClose();
                }}
              >
                ✕
              </button>
            </div>

            <div className="tv-mode__clock-group">
              {!prefs.minimal && <span className="tv-mode__date">{dateLabel}</span>}
              <span className="tv-mode__clock">{hhmm}</span>
            </div>
          </div>
        </header>

        {/* Zone 2: Center Hero Stage */}
        <main className="tv-mode__hero">
          {current ? (
            prefs.minimal ? (
              <div className="tv-mode__minimal-hero">
                <div className="tv-mode__eyebrow">
                  <span className="tv-mode__eyebrow-dot" />
                  <span>{current.startTime} – {current.endTime}</span>
                </div>
                <h1 className="tv-mode__title tv-mode__title--center">{current.label}</h1>
                <div className={`tv-mode__countdown${isFinalThreeMinutes ? ' tv-mode__countdown--urgent' : ''}`}>
                  {formatDisplayCountdown(tvState.remainingSec, prefs.secondsMode)}
                </div>
                <div className="tv-mode__progress-track tv-mode__progress-track--minimal">
                  <div
                    className="tv-mode__progress-fill"
                    style={{ width: `${Math.max(0.8, (current.progress ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="tv-mode__active-hero">
                {current.coverUrl ? (
                  <div className="tv-mode__poster">
                    <img src={current.coverUrl} alt={current.label} />
                  </div>
                ) : (
                  <div className="tv-mode__stripe" aria-hidden="true" />
                )}

                <div className="tv-mode__active-body">
                  <div className="tv-mode__eyebrow">
                    <span className="tv-mode__eyebrow-dot" />
                    <span>
                      {isCzech ? 'PRÁVĚ TEĎ' : 'NOW'} · {current.startTime} – {current.endTime}
                    </span>
                    {(current.projectName || current.calendarName) && (
                      <span className="tv-mode__tag">{current.projectName || current.calendarName}</span>
                    )}
                    {current.tentative && (
                      <span className="tv-mode__tag" style={{ borderStyle: 'dashed' }}>
                        ◐ {isCzech ? 'Možná nedokončím' : 'Tentative'}
                      </span>
                    )}
                  </div>

                  <h1 className="tv-mode__title">{current.label}</h1>

                  {(concurrentNow.length > 0 || current.playUrl) && (
                    <div className="tv-mode__inline-row">
                      {concurrentNow.map((other) => (
                        <span key={other.id} className="tv-mode__concurrent-pill">
                          <span className="tv-mode__dot" style={{ background: other.color }} />
                          <span>
                            {isCzech ? 'Zároveň:' : 'Also now:'} {other.label} ({other.startTime}–{other.endTime})
                          </span>
                        </span>
                      ))}
                      {current.playUrl && (
                        <a
                          href={current.playUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="tv-mode__play-btn"
                          onClick={() => alignMediaBlockToNow(current.id, current.durationMin)}
                        >
                          ▶ {isCzech ? 'Přehrát' : 'Play'}
                        </a>
                      )}
                    </div>
                  )}

                  <div className={`tv-mode__countdown${isFinalThreeMinutes ? ' tv-mode__countdown--urgent' : ''}`}>
                    {formatDisplayCountdown(tvState.remainingSec, prefs.secondsMode)}
                  </div>

                  <div className="tv-mode__progress">
                    <div className="tv-mode__progress-track">
                      <div
                        className="tv-mode__progress-fill"
                        style={{ width: `${Math.max(0.8, (current.progress ?? 0) * 100)}%` }}
                      />
                    </div>
                    <div className="tv-mode__progress-footer">
                      <span className="tv-mode__time-muted">{current.startTime}</span>
                      <span className="tv-mode__meta">{pct}% · {formatDurationMin(current.durationMin)}</span>
                      <span className="tv-mode__time-muted">{current.endTime}</span>
                    </div>
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="tv-mode__free-hero">
              <div className="tv-mode__free-eyebrow">{isCzech ? 'VOLNÝ ČAS' : 'FREE TIME'}</div>

              {next && tvState.startsInSec !== null ? (
                <div className="tv-mode__countdown">
                  {formatDisplayCountdown(tvState.startsInSec, prefs.secondsMode)}
                </div>
              ) : (
                <div className="tv-mode__free-clock">
                  <span className="tv-mode__countdown">{hhmm}</span>
                  {prefs.secondsMode === 'always' && <span className="tv-mode__free-sec">{ss}</span>}
                </div>
              )}

              {next && prefs.minimal && (
                <div className="tv-mode__free-next">
                  <span className="tv-mode__dot" style={{ background: next.color }} />
                  <span>{isCzech ? 'Další' : 'Up next'} · {next.startTime} {next.label}</span>
                </div>
              )}

              {!next && (
                <div className="tv-mode__free-done">
                  {isCzech ? 'Dnešní plán hotov' : 'All done for today'}
                </div>
              )}

              {!prefs.minimal && (tvState.todayMedia.length > 0 || hasBirthdays) && (
                <div className="tv-mode__free-extras">
                  {tvState.todayMedia.length > 0 && (
                    <div className="tv-mode__media-row">
                      {tvState.todayMedia.slice(0, 5).map((item) => (
                        <div key={item.id} className="tv-mode__media-thumb" title={item.title}>
                          <img src={item.coverUrl} alt={item.title} />
                        </div>
                      ))}
                    </div>
                  )}
                  {hasBirthdays && (
                    <div className="tv-mode__bday-card">
                      {todayBirthdays.length > 0 && (
                        <div className="tv-mode__bday-line">
                          🎂 <strong>{isCzech ? 'Dnes:' : 'Today:'}</strong> {todayBirthdays.join(', ')}
                        </div>
                      )}
                      {tomorrowBirthdays.length > 0 && (
                        <div className="tv-mode__bday-line tv-mode__bday-line--tomorrow">
                          🎂 <strong>{isCzech ? 'Zítra:' : 'Tomorrow:'}</strong> {tomorrowBirthdays.join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Zone 3: Original 2-column Vertical Bottom Horizon Dock */}
        {!prefs.minimal && (
          <footer className="tv-mode__dock">
            <div className="tv-mode__next-card">
              {next ? (
                <>
                  <div className="tv-mode__next-stripe" style={{ background: next.color }} />
                  <div className="tv-mode__next-body">
                    <div className="tv-mode__next-head">
                      <div className="tv-mode__next-eyebrow">
                        {isCzech ? 'DALŠÍ' : 'UP NEXT'}
                        {nextConcurrent.length > 0 && (
                          <span className="tv-mode__next-also">
                            {' '}· {isCzech ? 'ZÁROVEŇ' : 'TOGETHER'}
                          </span>
                        )}
                      </div>
                      {next.playUrl && (
                        <a
                          href={next.playUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="tv-mode__play-btn tv-mode__play-btn--sm"
                          onClick={() => alignMediaBlockToNow(next.id, next.durationMin)}
                        >
                          ▶ {isCzech ? 'Přehrát' : 'Play'}
                        </a>
                      )}
                    </div>
                    <div className="tv-mode__next-row">
                      <span className="tv-mode__next-title">
                        {next.label}
                        {nextConcurrent.length > 0 && (
                          <span className="tv-mode__next-concurrent">
                            {' + '}
                            {nextConcurrent.map((c) => c.label).join(' + ')}
                          </span>
                        )}
                      </span>
                      <span className="tv-mode__next-dur">{formatDurationMin(next.durationMin)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="tv-mode__next-empty">
                  {isCzech ? 'Žádné další dnešní bloky' : 'No more blocks scheduled today'}
                </div>
              )}
            </div>

            <div className="tv-mode__upcoming">
              {upcomingAfterNext.length > 0 ? (
                upcomingAfterNext.slice(0, 4).map((item, idx) => (
                  <div
                    key={`${item.id}-${item.startMin}`}
                    className="tv-mode__upcoming-row"
                    style={{ opacity: [0.85, 0.65, 0.45, 0.35][idx] ?? 0.35 }}
                  >
                    <span className="tv-mode__upcoming-time">{item.startTime}</span>
                    <span className="tv-mode__dot" style={{ background: item.color }} />
                    <span className="tv-mode__upcoming-label">{item.label}</span>
                  </div>
                ))
              ) : tvState.quote ? (
                <div className="tv-mode__quote">“{tvState.quote}”</div>
              ) : null}
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
