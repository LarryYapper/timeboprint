import { useEffect, useRef, useState } from 'react';
import { formatPrintVersion, resolvePrintVersion } from '../core/printVersion';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

/**
 * Version badge next to the masthead date.
 * Matches the paper while nothing changed; switches to the next version
 * (with a "changed" marker) once the digital plan diverges from the printout.
 */
export function VersionBadge() {
  const { t, locale } = useT();
  const doc = usePlanner((s) => s.doc);
  const recordPrint = usePlanner((s) => s.recordPrint);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const onAfterPrint = () => recordPrint();
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, [recordPrint]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!doc) return null;

  const history = doc.printHistory ?? [];
  const info = resolvePrintVersion(doc);
  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  const stateTitle =
    info.state === 'printed'
      ? t.versionMatchesPaper
      : info.state === 'changed'
        ? t.versionChangedSince(info.lastPrinted ?? '')
        : t.versionNoPrints;

  return (
    <span className="version" ref={wrapRef}>
      <button
        type="button"
        className={`version__badge version__badge--${info.state}`}
        aria-expanded={open}
        aria-label={t.versionBadgeAria(info.current)}
        title={stateTitle}
        onClick={() => setOpen((v) => !v)}
      >
        {info.current}
        {info.state === 'changed' && <span className="version__dot" aria-hidden="true" />}
      </button>
      {open && (
        <div className="version__pop no-print" role="dialog" aria-label={t.versionHistoryTitle}>
          <div className="version__title">{t.versionHistoryTitle}</div>
          <div className={`version__status version__status--${info.state}`}>{stateTitle}</div>
          <ol className="version__list">
            {info.state !== 'printed' && (
              <li className="version__row is-current">
                <span className="version__v">{info.current}</span>
                <span className="version__meta">{t.versionNextPrint}</span>
              </li>
            )}
            {history
              .map((rec, i) => ({ rec, v: formatPrintVersion(i), i }))
              .reverse()
              .map(({ rec, v, i }) => (
                <li
                  key={`${v}-${rec.at}`}
                  className={`version__row${info.state === 'printed' && i === history.length - 1 ? ' is-current' : ''}`}
                >
                  <span className="version__v">{v}</span>
                  <span className="version__meta">{t.versionPrintedAt(fmtTime(rec.at))}</span>
                </li>
              ))}
          </ol>
        </div>
      )}
    </span>
  );
}
