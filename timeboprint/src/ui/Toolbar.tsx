import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDaysISO } from '../../shared/date.ts';
import { analyzeWellbeing, resolveWellbeingSettings } from '../core/wellbeing';
import { useT } from '../i18n';
import { todayISO, usePlanner } from '../store/usePlanner';
import { PrePrintCheckDialog } from './PrePrintCheckDialog';
import { WakeUpPopover } from './WakeUpPopover';
import {
  BookIcon,
  CalendarSyncIcon,
  DisplayModeIcon,
  FilmIcon,
  PlusIcon,
  PrinterIcon,
  SettingsIcon,
  TodoistIcon,
  TvIcon,
} from './TaskIcons';
import { WellbeingMonitor } from './WellbeingMonitor';

export function Toolbar({
  onOpenSettings,
  onOpenBooks,
  onOpenTvShows,
  onOpenMovies,
  onOpenTvDisplayMode,
}: {
  onOpenSettings?: () => void;
  onOpenBooks?: () => void;
  onOpenTvShows?: () => void;
  onOpenMovies?: () => void;
  onOpenTvDisplayMode?: () => void;
}) {
  const { lang, t } = useT();
  const doc = usePlanner((s) => s.doc);
  const settings = usePlanner((s) => s.settings);
  const openDate = usePlanner((s) => s.openDate);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const calendarSyncing = usePlanner((s) => s.calendarSyncing);
  const todoistSyncing = usePlanner((s) => s.todoistSyncing);
  const syncCalendar = usePlanner((s) => s.syncCalendar);
  const syncTodoist = usePlanner((s) => s.syncTodoist);
  const taskSyncStatus = usePlanner((s) => s.taskSyncStatus);
  const retryTaskSync = usePlanner((s) => s.retryTaskSync);
  const bannerError = usePlanner((s) => s.bannerError);
  const dismissBannerError = usePlanner((s) => s.dismissBannerError);
  const warnings = usePlanner((s) => s.warnings);
  const dismissWarnings = usePlanner((s) => s.dismissWarnings);
  const lastWakeUpSnapshot = usePlanner((s) => s.lastWakeUpSnapshot);
  const undoWakeUpReplan = usePlanner((s) => s.undoWakeUpReplan);
  const [prePrintOpen, setPrePrintOpen] = useState(false);

  const wellbeingCfg = useMemo(
    () => resolveWellbeingSettings(settings.wellbeing),
    [settings.wellbeing],
  );
  const wellbeingReport = useMemo(
    () =>
      doc
        ? analyzeWellbeing(doc, settings.wellbeing)
        : { enabled: wellbeingCfg.enabled, awakeStartMin: 0, awakeEndMin: 0, issues: [] },
    [doc, settings.wellbeing, wellbeingCfg.enabled],
  );

  const openCreator = useCallback(() => usePlanner.getState().openCreator(), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.key === 'q' || e.key === 'Q') && !e.metaKey && !e.ctrlKey && !e.altKey
          && !(e.target as HTMLElement)?.matches?.('input,textarea,select')) {
        e.preventDefault();
        openCreator();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openCreator]);

  if (!doc) return null;

  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);

  const syncingTaskIds = Object.entries(taskSyncStatus)
    .filter(([, st]) => st === 'syncing')
    .map(([id]) => id);
  const failedTaskIds = Object.entries(taskSyncStatus)
    .filter(([, st]) => st === 'error')
    .map(([id]) => id);

  return (
    <>
      <div className="toolbar no-print">
        <div className="toolbar__paper">
          <div className="toolbar__group">
            <div className="seg" role="group" aria-label={t.quickDaySwitch}>
              <button
                className={`seg__btn${doc.date === today ? ' is-on' : ''}`}
                aria-pressed={doc.date === today}
                onClick={() => void openDate(today)}
              >
                {t.today}
              </button>
              <button
                className={`seg__btn${doc.date === tomorrow ? ' is-on' : ''}`}
                aria-pressed={doc.date === tomorrow}
                onClick={() => void openDate(tomorrow)}
              >
                {t.tomorrow}
              </button>
            </div>
            <button
              type="button"
              className="btn toolbar-icon-btn toolbar__desktop-only"
              aria-label={t.quickAddTitle}
              title={t.addBlockTitle}
              onClick={openCreator}
            >
              <PlusIcon />
            </button>
            {doc.date === today && (
              <span className="toolbar__desktop-only">
                <WakeUpPopover />
              </span>
            )}
          </div>
          {(onOpenBooks || onOpenTvShows || onOpenMovies) && (
            <div className="seg toolbar__desktop-only" role="group" aria-label={t.toolbarMediaGroupAria}>
              {onOpenBooks && (
                <button
                  type="button"
                  className="seg__btn toolbar-icon-seg"
                  aria-label={t.toolbarBooksBtn}
                  title={t.bookManageTitle}
                  onClick={onOpenBooks}
                >
                  <BookIcon />
                </button>
              )}
              {onOpenTvShows && (
                <button
                  type="button"
                  className="seg__btn toolbar-icon-seg"
                  aria-label={t.toolbarTvBtn}
                  title={t.tvManageTitle}
                  onClick={onOpenTvShows}
                >
                  <TvIcon />
                </button>
              )}
              {onOpenMovies && (
                <button
                  type="button"
                  className="seg__btn toolbar-icon-seg"
                  aria-label={t.toolbarMoviesBtn}
                  title={t.movieManageTitle}
                  onClick={onOpenMovies}
                >
                  <FilmIcon />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="toolbar__side">
          <WellbeingMonitor report={wellbeingReport} onOpenSettings={onOpenSettings} />

          {secretsStatus.googleConnected ? (
            <button
              type="button"
              className={`btn toolbar-icon-btn toolbar__desktop-only${calendarSyncing ? ' is-syncing' : ''}`}
              aria-label={calendarSyncing ? t.calSyncing : t.refreshGcal}
              title={calendarSyncing ? t.calSyncing : t.refreshGcal}
              disabled={calendarSyncing}
              onClick={() => void syncCalendar()}
            >
              <CalendarSyncIcon />
              <span className={`toolbar-icon-btn__dot dot ${calendarSyncing ? 'dot--sync' : 'dot--ok'}`} />
            </button>
          ) : (
            onOpenSettings && (
              <button
                type="button"
                className="btn toolbar-icon-btn toolbar__desktop-only"
                aria-label={t.connectGcal}
                title={t.connectGcal}
                onClick={onOpenSettings}
              >
                <CalendarSyncIcon />
                <span className="toolbar-icon-btn__dot dot dot--idle" />
              </button>
            )
          )}

          {secretsStatus.hasTodoistToken && (
            <>
              <button
                type="button"
                className={`btn toolbar-icon-btn toolbar__desktop-only${todoistSyncing || syncingTaskIds.length > 0 ? ' is-syncing' : ''}`}
                aria-label={
                  todoistSyncing
                    ? t.todoistSyncing
                    : syncingTaskIds.length > 0
                      ? `${t.syncingEllipsis} (${syncingTaskIds.length})`
                      : t.refreshTodoist
                }
                title={
                  todoistSyncing
                    ? t.todoistSyncing
                    : syncingTaskIds.length > 0
                      ? `${t.syncingEllipsis} (${syncingTaskIds.length})`
                      : t.refreshTodoist
                }
                disabled={todoistSyncing}
                onClick={() => void syncTodoist()}
              >
                <TodoistIcon />
                <span className={`toolbar-icon-btn__dot dot ${
                  failedTaskIds.length > 0
                    ? 'dot--err'
                    : todoistSyncing || syncingTaskIds.length > 0
                      ? 'dot--sync'
                      : 'dot--ok'
                }`} />
              </button>
              {failedTaskIds.length > 0 && (
                <button
                  className="btn btn--danger btn--sm"
                  onClick={() => {
                    for (const id of failedTaskIds) void retryTaskSync(id);
                  }}
                >
                  {t.retry} ({failedTaskIds.length})
                </button>
              )}
            </>
          )}

          <span className="toolbar__divider toolbar__desktop-only" aria-hidden="true" />

          <button
            type="button"
            className="btn btn--primary toolbar-print-btn"
            aria-label={t.printBtn}
            title={t.printBtn}
            onClick={() => {
              if (
                wellbeingCfg.enabled
                && wellbeingCfg.prePrintCheck
                && wellbeingReport.issues.length > 0
              ) {
                setPrePrintOpen(true);
              } else {
                window.print();
              }
            }}
          >
            <PrinterIcon />
            <span className="toolbar-print__label">{t.printBtn}</span>
          </button>
          {onOpenTvDisplayMode && (
            <button
              type="button"
              className="btn toolbar-icon-btn"
              aria-label={t.tvDisplayModeBtn}
              title={t.tvDisplayModeBtn}
              onClick={onOpenTvDisplayMode}
            >
              <DisplayModeIcon />
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="btn toolbar-icon-btn"
              aria-label={t.settingsBtn}
              title={t.settingsBtn}
              onClick={onOpenSettings}
            >
              <SettingsIcon />
            </button>
          )}
        </div>
      </div>

      {prePrintOpen && (
        <PrePrintCheckDialog
          report={wellbeingReport}
          onClose={() => setPrePrintOpen(false)}
          onPrintAnyway={() => {
            setPrePrintOpen(false);
            window.print();
          }}
        />
      )}

      {bannerError && (
        <div className="no-print toolbar__banner toolbar__banner--error" role="alert">
          <span>{bannerError}</span>
          <button className="btn btn--icon btn--ghost btn--sm" aria-label={t.dismiss} onClick={dismissBannerError}>✕</button>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="no-print toolbar__banner toolbar__banner--warn" role="status">
          <span>{warnings.join(' · ')}</span>
          {lastWakeUpSnapshot && (
            <button
              type="button"
              className="btn btn--sm"
              onClick={undoWakeUpReplan}
              style={{ marginLeft: 'auto', marginRight: 6 }}
            >
              {lang === 'en' ? 'Undo replan' : 'Vrátit zpět'}
            </button>
          )}
          <button className="btn btn--icon btn--ghost btn--sm" aria-label={t.dismiss} onClick={dismissWarnings}>✕</button>
        </div>
      )}
    </>
  );
}
