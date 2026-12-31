import { useEffect, useRef, useState } from 'react';
import { todayISOInZone } from '../shared/date.ts';
import { flushAllPendingDaySaves, usePlanner } from './store/usePlanner';
import { Planner } from './ui/Planner';
import { Toolbar } from './ui/Toolbar';
import { SettingsDialog } from './ui/SettingsDialog';
import { BooksDialog } from './ui/BooksDialog';
import { CreateBlockDialog } from './ui/CreateBlockDialog';
import { MoviesDialog } from './ui/MoviesDialog';
import { SetupWizardDialog } from './ui/SetupWizardDialog';
import { TvDisplayMode } from './ui/TvDisplayMode';
import { TvShowsDialog } from './ui/TvShowsDialog';
import { UndoToast } from './ui/UndoToast';
import { UpdateBanner } from './ui/UpdateBanner';

export default function App() {
  const bootstrap = usePlanner((s) => s.bootstrap);
  const checkForUpdate = usePlanner((s) => s.checkForUpdate);
  const doc = usePlanner((s) => s.doc);
  const bannerError = usePlanner((s) => s.bannerError);
  const syncCalendar = usePlanner((s) => s.syncCalendar);
  const googleConnected = usePlanner((s) => s.secretsStatus.googleConnected);
  const theme = usePlanner((s) => s.settings.theme ?? 'light');
  const selectedId = usePlanner((s) => s.selectedId);
  const remove = usePlanner((s) => s.remove);
  const undoLastDelete = usePlanner((s) => s.undoLastDelete);
  const openDate = usePlanner((s) => s.openDate);
  const refreshCurrentDayFromServer = usePlanner((s) => s.refreshCurrentDayFromServer);
  const lastLocalDateRef = useRef(todayISOInZone());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [booksDialogOpen, setBooksDialogOpen] = useState(false);
  const [tvDialogOpen, setTvDialogOpen] = useState(false);
  const [moviesDialogOpen, setMoviesDialogOpen] = useState(false);
  const [tvDisplayModeOpen, setTvDisplayModeOpen] = useState(false);

  // Apply light / dark / system browser theme (printing always forces white paper in CSS)
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.dataset.theme = 'dark';
      return;
    }
    if (theme === 'light') {
      delete root.dataset.theme;
      return;
    }
    const mq = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    const apply = () => {
      if (mq?.matches) root.dataset.theme = 'dark';
      else delete root.dataset.theme;
    };
    apply();
    mq?.addEventListener?.('change', apply);
    return () => mq?.removeEventListener?.('change', apply);
  }, [theme]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const googleStatus = params.get('google');
    const googleError = params.get('google_error');
    if (googleStatus || googleError) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    void bootstrap(todayISOInZone()).then(() => {
      void checkForUpdate();
      const state = usePlanner.getState();
      if (googleError) {
        usePlanner.setState({ bannerError: googleError });
        setSettingsOpen(true);
      } else if (googleStatus === 'connected') {
        setSettingsOpen(true);
      } else if (
        state.settings.setupCompleted !== true
        && !state.secretsStatus.googleConnected
        && !state.secretsStatus.hasTodoistToken
        && !state.secretsStatus.onAirConnected
        && !state.secretsStatus.hasTmdbKey
      ) {
        setWizardOpen(true);
      }
    });
  }, [bootstrap, checkForUpdate]);

  // Periodic silent refresh of Google Calendar every 5 minutes while tab is open.
  useEffect(() => {
    if (!googleConnected) return;
    const timer = setInterval(() => {
      void syncCalendar();
    }, 5 * 60_000);
    return () => clearInterval(timer);
  }, [googleConnected, syncCalendar]);

  // Day-rollover & focus auto-refresh (handles overnight open windows)
  useEffect(() => {
    const checkRollover = () => {
      const currentToday = todayISOInZone();
      if (currentToday !== lastLocalDateRef.current) {
        lastLocalDateRef.current = currentToday;
        void openDate(currentToday);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushAllPendingDaySaves();
        return;
      }
      if (document.visibilityState === 'visible') {
        checkRollover();
        void refreshCurrentDayFromServer({ force: true });
      }
    };
    const onPageHide = () => {
      flushAllPendingDaySaves();
    };
    window.addEventListener('focus', checkRollover);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(checkRollover, 60_000);
    return () => {
      window.removeEventListener('focus', checkRollover);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
    };
  }, [openDate, refreshCurrentDayFromServer]);

  // Live two-way sync across Desktop, Mobile, and Android TV via SSE `/api/tv/events`
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/tv/events');
    const onScheduleChanged = () => {
      void refreshCurrentDayFromServer();
    };
    es.addEventListener('schedule-changed', onScheduleChanged);
    return () => {
      es.removeEventListener('schedule-changed', onScheduleChanged);
      es.close();
    };
  }, [refreshCurrentDayFromServer]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey
          && !(e.target as HTMLElement).matches('input,textarea,select')) {
        if (usePlanner.getState().undoToast) {
          e.preventDefault();
          undoLastDelete();
          return;
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId
          && !(e.target as HTMLElement).matches('input,textarea,select')) {
        remove(selectedId);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, remove, undoLastDelete]);

  return (
    <div>
      {!doc ? (
        <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div className="dialog__card dialog__card--slim" style={{ marginTop: 0 }}>
            <h3>TimeboPrint</h3>
            {bannerError ? (
              <>
                <div className="toolbar__banner toolbar__banner--error" role="alert" style={{ borderRadius: 4, marginBottom: 12 }}>
                  <span>{bannerError}</span>
                </div>
                <div className="dialog__hint" style={{ marginBottom: 12 }}>
                  Make sure the TimeboPrint companion server (<code>node server/index.ts</code>) is running on port 5173 (or 3001 in dev mode).
                </div>
                <button className="btn btn--primary" onClick={() => void bootstrap(todayISOInZone())}>
                  Retry
                </button>
              </>
            ) : (
              <div className="dialog__hint">Loading planner…</div>
            )}
          </div>
        </div>
      ) : (
        <>
          <Toolbar
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenBooks={() => setBooksDialogOpen(true)}
            onOpenTvShows={() => setTvDialogOpen(true)}
            onOpenMovies={() => setMoviesDialogOpen(true)}
            onOpenTvDisplayMode={() => setTvDisplayModeOpen(true)}
          />
          <UpdateBanner />
          <Planner
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenBooks={() => setBooksDialogOpen(true)}
            onOpenTvShows={() => setTvDialogOpen(true)}
            onOpenMovies={() => setMoviesDialogOpen(true)}
          />
          <CreateBlockDialog />
          {settingsOpen && (
            <SettingsDialog
              onClose={() => setSettingsOpen(false)}
              onOpenTvShows={() => setTvDialogOpen(true)}
              onOpenWizard={() => {
                setSettingsOpen(false);
                setWizardOpen(true);
              }}
            />
          )}
          {wizardOpen && (
            <SetupWizardDialog
              onClose={() => setWizardOpen(false)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
          {booksDialogOpen && <BooksDialog onClose={() => setBooksDialogOpen(false)} />}
          {tvDialogOpen && <TvShowsDialog onClose={() => setTvDialogOpen(false)} />}
          {moviesDialogOpen && <MoviesDialog onClose={() => setMoviesDialogOpen(false)} />}
          {tvDisplayModeOpen && <TvDisplayMode onClose={() => setTvDisplayModeOpen(false)} />}
          <UndoToast />
        </>
      )}
    </div>
  );
}
