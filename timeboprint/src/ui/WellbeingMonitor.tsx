import { useEffect, useRef, useState } from 'react';
import type { AppLanguage } from '../../shared/types.ts';
import {
  formatDurationHuman,
  formatMinHHMM,
  type WellbeingIssue,
  type WellbeingReport,
} from '../core/wellbeing';
import { useT, type Messages } from '../i18n';
import { usePlanner } from '../store/usePlanner';
import { BreakIcon, SnackIcon } from './TaskIcons';

function describeWellbeingIssue(
  issue: WellbeingIssue,
  lang: AppLanguage,
  t: Messages,
): string {
  const dur = formatDurationHuman(issue.durationMin, lang);
  switch (issue.kind) {
    case 'break_needed':
      return t.wellbeingIssueBreak(dur);
    case 'missing_afternoon_snack':
      return t.wellbeingIssueAfternoonSnack(dur);
    case 'missing_evening_snack':
      return t.wellbeingIssueEveningSnack(dur);
    case 'hunger_gap':
      return t.wellbeingIssueHunger(dur);
  }
}

export function WellbeingIssueList({ issues }: { issues: WellbeingIssue[] }) {
  const { lang, t } = useT();
  const insertWellbeingFix = usePlanner((s) => s.insertWellbeingFix);
  const dismissIssue = usePlanner((s) => s.dismissWellbeingIssue);
  const setHoveredIssue = usePlanner((s) => s.setHoveredWellbeingIssueId);

  return (
    <div className="wellbeing-list">
      {issues.map((issue) => {
        const rangeText = `${formatMinHHMM(issue.startMin)}–${formatMinHHMM(issue.endMin)}`;
        const fixTime = formatMinHHMM(issue.suggestedStartMin);
        const btnText =
          issue.fixKind === 'snack'
            ? t.wellbeingInsertSnackBtn(fixTime)
            : t.wellbeingInsertBreakBtn(fixTime);
        return (
          <div
            key={issue.id}
            className={`wellbeing-item wellbeing-item--${issue.fixKind}`}
            onMouseEnter={() => setHoveredIssue(issue.id)}
            onMouseLeave={() => setHoveredIssue(null)}
          >
            <div className="wellbeing-item__info">
              <div className="wellbeing-item__range">
                <span
                  className={`wellbeing-item__dot wellbeing-item__dot--${issue.fixKind}`}
                />
                <span>{rangeText}</span>
              </div>
              <div className="wellbeing-item__desc">
                {describeWellbeingIssue(issue, lang, t)}
              </div>
            </div>
            <div className="wellbeing-item__actions">
              <button
                type="button"
                className={`btn btn--sm wellbeing-item__fix wellbeing-item__fix--${issue.fixKind}`}
                onClick={() =>
                  insertWellbeingFix({
                    fixKind: issue.fixKind,
                    startMin: issue.suggestedStartMin,
                    durationMin: issue.suggestedDurationMin,
                  })
                }
              >
                {btnText}
              </button>
              <button
                type="button"
                className="btn btn--icon btn--ghost btn--sm wellbeing-item__dismiss"
                title={t.wellbeingDismissAria}
                aria-label={t.wellbeingDismissAria}
                onClick={() => dismissIssue(issue.id)}
              >
                ×
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function WellbeingMonitor({
  report,
  onOpenSettings,
}: {
  report: WellbeingReport;
  onOpenSettings?: () => void;
}) {
  const { t } = useT();
  const fixAll = usePlanner((s) => s.fixAllWellbeingIssues);
  const restoreDismissed = usePlanner((s) => s.restoreDismissedWellbeingIssues);
  const dismissedCount = usePlanner((s) => s.doc?.dismissedWellbeingIds?.length ?? 0);
  const setHoveredIssue = usePlanner((s) => s.setHoveredWellbeingIssueId);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocPointerDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setHoveredIssue(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        setHoveredIssue(null);
      }
    }
    document.addEventListener('mousedown', onDocPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, setHoveredIssue]);

  if (!report.enabled) return null;

  const count = report.issues.length;
  const hasWarn = count > 0;
  const breakCount = report.issues.filter((i) => i.fixKind === 'break').length;
  const snackCount = report.issues.filter((i) => i.fixKind === 'snack').length;

  return (
    <div className="wellbeing-wrap no-print" ref={wrapRef}>
      <button
        type="button"
        className={`btn wellbeing-pill ${hasWarn ? 'wellbeing-pill--warn' : 'wellbeing-pill--ok'}`}
        aria-expanded={open}
        aria-label={hasWarn ? t.wellbeingPillWarn(count) : t.wellbeingPillOk}
        title={hasWarn ? t.wellbeingTitleWarn(count) : t.wellbeingTitleOk}
        onClick={() => {
          setOpen((v) => {
            if (v) setHoveredIssue(null);
            return !v;
          });
        }}
      >
        {!hasWarn ? (
          <>
            <span className="dot dot--ok" />
            <span>{t.wellbeingPillOkShort}</span>
          </>
        ) : (
          <>
            {breakCount > 0 && (
              <span className="wellbeing-pill__part wellbeing-pill__part--break">
                <BreakIcon />
                <span>{t.wellbeingMissingBreaks(breakCount)}</span>
              </span>
            )}
            {breakCount > 0 && snackCount > 0 && (
              <span className="wellbeing-pill__sep" aria-hidden="true">·</span>
            )}
            {snackCount > 0 && (
              <span className="wellbeing-pill__part wellbeing-pill__part--snack">
                <SnackIcon />
                <span>{t.wellbeingMissingSnacks(snackCount)}</span>
              </span>
            )}
          </>
        )}
      </button>

      {open && (
        <div
          className="wellbeing-pop"
          role="dialog"
          aria-label={t.wellbeingPopoverHeading}
        >
          <div className="wellbeing-pop__head">
            <span className="wellbeing-pop__title">{t.wellbeingPopoverHeading}</span>
            {count > 1 && (
              <button
                type="button"
                className="btn btn--sm btn--primary"
                onClick={() => fixAll()}
              >
                {t.wellbeingFixAll(count)}
              </button>
            )}
          </div>

          {count === 0 ? (
            <div className="wellbeing-pop__ok">{t.wellbeingAllOkMsg}</div>
          ) : (
            <WellbeingIssueList issues={report.issues} />
          )}

          {(onOpenSettings || dismissedCount > 0) && (
            <div className="wellbeing-pop__foot">
              {dismissedCount > 0 ? (
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => restoreDismissed()}
                >
                  ↺ {t.wellbeingRestoreDismissed(dismissedCount)}
                </button>
              ) : (
                <span />
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    setOpen(false);
                    setHoveredIssue(null);
                    onOpenSettings();
                  }}
                >
                  ⚙ {t.wellbeingAdjustLimits}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
