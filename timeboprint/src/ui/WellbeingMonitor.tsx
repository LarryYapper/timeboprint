import { useEffect, useRef, useState } from 'react';
import type { AppLanguage } from '../../shared/types.ts';
import {
  classifyBlock,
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

function WellbeingDayStrip({ report }: { report: WellbeingReport }) {
  const { t } = useT();
  const doc = usePlanner((s) => s.doc);
  if (!doc) return null;
  const span = Math.max(60, report.awakeEndMin - report.awakeStartMin);
  const toPct = (m: number) =>
    `${Math.max(0, Math.min(100, ((m - report.awakeStartMin) / span) * 100))}%`;
  const toWidth = (a: number, b: number) =>
    `${Math.max(2, Math.min(100, ((b - a) / span) * 100))}%`;

  const restBlocks = doc.blocks
    .map((b) => ({ block: b, kind: classifyBlock(b) }))
    .filter(({ block, kind }) =>
      (kind === 'food' || kind === 'break')
      && block.endMin > report.awakeStartMin
      && block.startMin < report.awakeEndMin,
    );

  return (
    <div className="wellbeing-strip" aria-label={t.wellbeingTimelineAria}>
      <span className="wellbeing-strip__edge">{formatMinHHMM(report.awakeStartMin)}</span>
      <div className="wellbeing-strip__track">
        {report.issues.map((iss) => (
          <span
            key={`w-${iss.id}`}
            className={`wellbeing-strip__seg wellbeing-strip__seg--warn-${iss.fixKind}`}
            style={{ left: toPct(iss.startMin), width: toWidth(iss.startMin, iss.endMin) }}
          />
        ))}
        {restBlocks.map(({ block, kind }) => (
          <span
            key={`b-${block.id}`}
            className={`wellbeing-strip__seg wellbeing-strip__seg--${kind}`}
            style={{
              left: toPct(Math.max(report.awakeStartMin, block.startMin)),
              width: toWidth(
                Math.max(report.awakeStartMin, block.startMin),
                Math.min(report.awakeEndMin, block.endMin),
              ),
            }}
            title={`${block.label} (${formatMinHHMM(block.startMin)}–${formatMinHHMM(block.endMin)})`}
          />
        ))}
      </div>
      <span className="wellbeing-strip__edge">{formatMinHHMM(report.awakeEndMin)}</span>
    </div>
  );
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
        const slots =
          issue.candidateSlots && issue.candidateSlots.length > 0
            ? issue.candidateSlots
            : [issue.suggestedStartMin];
        const primarySlot = slots[0];
        const altSlots = slots.slice(1, 3);
        const primaryTime = formatMinHHMM(primarySlot);
        const btnText =
          issue.fixKind === 'snack'
            ? t.wellbeingInsertSnackBtn(primaryTime)
            : t.wellbeingInsertBreakBtn(primaryTime);

        return (
          <div
            key={issue.id}
            className={`wellbeing-item wellbeing-item--${issue.fixKind}`}
            onMouseEnter={() => setHoveredIssue(issue.id)}
            onMouseLeave={() => setHoveredIssue(null)}
          >
            <div className="wellbeing-item__top">
              <div className="wellbeing-item__info">
                <div className="wellbeing-item__range">
                  <span className={`wellbeing-item__icon wellbeing-item__icon--${issue.fixKind}`}>
                    {issue.fixKind === 'snack' ? <SnackIcon /> : <BreakIcon />}
                  </span>
                  <span>{rangeText}</span>
                </div>
                <div className="wellbeing-item__desc">
                  {describeWellbeingIssue(issue, lang, t)}
                </div>
              </div>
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

            <div className="wellbeing-item__slots">
              <button
                type="button"
                className={`btn btn--sm wellbeing-item__fix wellbeing-item__fix--${issue.fixKind}`}
                onClick={() =>
                  insertWellbeingFix({
                    fixKind: issue.fixKind,
                    startMin: primarySlot,
                    durationMin: issue.suggestedDurationMin,
                  })
                }
              >
                {btnText}
              </button>
              {altSlots.map((slotMin) => (
                <button
                  key={slotMin}
                  type="button"
                  className="btn btn--sm wellbeing-item__alt"
                  onClick={() =>
                    insertWellbeingFix({
                      fixKind: issue.fixKind,
                      startMin: slotMin,
                      durationMin: issue.suggestedDurationMin,
                    })
                  }
                >
                  {formatMinHHMM(slotMin)}
                </button>
              ))}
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
        data-count={hasWarn ? String(count) : undefined}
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
            <span aria-hidden="true">✓</span>
            <span className="wellbeing-pill__label-full">{t.wellbeingPillOkShort}</span>
          </>
        ) : (
          <>
            {breakCount > 0 && (
              <span className="wellbeing-pill__part wellbeing-pill__part--break">
                <BreakIcon />
                <span className="wellbeing-pill__label-full">{t.wellbeingMissingBreaks(breakCount)}</span>
              </span>
            )}
            {breakCount > 0 && snackCount > 0 && (
              <span className="wellbeing-pill__sep wellbeing-pill__label-full" aria-hidden="true">·</span>
            )}
            {snackCount > 0 && (
              <span className="wellbeing-pill__part wellbeing-pill__part--snack">
                <SnackIcon />
                <span className="wellbeing-pill__label-full">{t.wellbeingMissingSnacks(snackCount)}</span>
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

          <WellbeingDayStrip report={report} />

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
