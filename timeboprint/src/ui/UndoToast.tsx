import { useEffect } from 'react';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

export function UndoToast() {
  const { t } = useT();
  const undoToast = usePlanner((s) => s.undoToast);
  const undoLastDelete = usePlanner((s) => s.undoLastDelete);
  const dismissUndoToast = usePlanner((s) => s.dismissUndoToast);

  useEffect(() => {
    if (!undoToast) return;
    const timer = setTimeout(() => {
      dismissUndoToast();
    }, 6500);
    return () => clearTimeout(timer);
  }, [undoToast, dismissUndoToast]);

  if (!undoToast) return null;

  return (
    <div className="undo-toast no-print" role="status" aria-live="polite">
      <span className="undo-toast__msg">{t.undoDeleted(undoToast.label)}</span>
      <button type="button" className="undo-toast__btn" onClick={undoLastDelete}>
        {t.undoBtn}
      </button>
      <button
        type="button"
        className="undo-toast__close"
        aria-label={t.close}
        onClick={dismissUndoToast}
      >
        ✕
      </button>
    </div>
  );
}
