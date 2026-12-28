import { useEffect } from 'react';
import type { WellbeingReport } from '../core/wellbeing';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';
import { WellbeingIssueList } from './WellbeingMonitor';

export function PrePrintCheckDialog({
  report,
  onClose,
  onPrintAnyway,
}: {
  report: WellbeingReport;
  onClose: () => void;
  onPrintAnyway: () => void;
}) {
  const { t } = useT();
  const fixAll = usePlanner((s) => s.fixAllWellbeingIssues);
  const setHoveredIssue = usePlanner((s) => s.setHoveredWellbeingIssueId);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setHoveredIssue(null);
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, setHoveredIssue]);

  const count = report.issues.length;

  return (
    <div
      className="dialog no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.prePrintTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setHoveredIssue(null);
          onClose();
        }
      }}
    >
      <div className="dialog__card dialog__card--slim">
        <h3>{t.prePrintTitle}</h3>

        {count > 0 ? (
          <>
            <p className="wellbeing-preprint__sub">{t.prePrintSubtitle}</p>
            <WellbeingIssueList issues={report.issues} />
          </>
        ) : (
          <div className="wellbeing-pop__ok" style={{ marginBottom: 8 }}>
            ✓ {t.prePrintResolvedMsg}
          </div>
        )}

        <div className="dialog__actions" style={{ marginTop: 14, justifyContent: 'space-between' }}>
          <div>
            {count > 1 && (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => fixAll()}
              >
                {t.wellbeingFixAll(count)}
              </button>
            )}
          </div>
          <div style={{ display: 'inline-flex', gap: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setHoveredIssue(null);
                onClose();
              }}
            >
              {count > 0 ? t.prePrintFixFirst : t.close}
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setHoveredIssue(null);
                onPrintAnyway();
              }}
            >
              {count > 0 ? t.prePrintAnyway : t.prePrintNow}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
