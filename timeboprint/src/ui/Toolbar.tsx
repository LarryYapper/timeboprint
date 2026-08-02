import { useCallback, useEffect } from 'react';
import { usePlanner } from '../store/usePlanner';
import { useIgorSync } from './useIgorSync';

function addDays(date: string, delta: number): string {
  // Work in local date components to avoid UTC round-trip shifting the day
  // in timezones ahead of UTC (e.g. CEST).
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function Toolbar({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const doc = usePlanner((s) => s.doc);
  const openDate = usePlanner((s) => s.openDate);
  const remove = usePlanner((s) => s.remove);
  const selectedId = usePlanner((s) => s.selectedId);
  const importing = usePlanner((s) => s.importing);
  const importError = usePlanner((s) => s.importError);
  const dismissImportError = usePlanner((s) => s.dismissImportError);
  const todoistToken = usePlanner((s) => s.settings.todoistToken);
  const refreshImport = usePlanner((s) => s.refreshImport);
  const importHorizon = usePlanner((s) => s.importHorizon);
  const setImportHorizon = usePlanner((s) => s.setImportHorizon);
  const googleClientId = usePlanner((s) => s.settings.googleClientId);
  const loadBirthdays = usePlanner((s) => s.loadBirthdays);
  const igor = useIgorSync();

  // Open the shared block-creator popup (see CreateBlockDialog). No prefill here, so
  // it defaults to the start of the day; clicking an empty grid cell opens the same
  // popup prefilled with the clicked time.
  const openCreator = useCallback(() => usePlanner.getState().openCreator(), []);

  // "Q" anywhere (outside a text field) opens the creator, mirroring the button.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.key === 'q' || e.key === 'Q') && !e.metaKey && !e.ctrlKey && !e.altKey
          && !(e.target as HTMLElement)?.matches?.('input,textarea')) {
        e.preventDefault();
        openCreator();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openCreator]);

  if (!doc) return null;

  return (
    <>
      <div className="toolbar no-print">
        <button className="btn btn--icon" aria-label="Previous day" onClick={() => openDate(addDays(doc.date, -1))}>◀</button>
        <input className="input" type="date" value={doc.date} onChange={(e) => openDate(e.target.value)} />
        <button className="btn btn--icon" aria-label="Next day" onClick={() => openDate(addDays(doc.date, 1))}>▶</button>
        <button className="btn" title="Add a block (shortcut: Q)" onClick={openCreator}>Add block</button>
        <button className="btn" disabled={!selectedId} onClick={() => selectedId && remove(selectedId)}>Delete</button>
        <span className="toolbar__spacer" />
        {todoistToken && (
          <div className="seg" role="group" aria-label="Import scope">
            <button
              className={`seg__btn${importHorizon === 'today' ? ' is-on' : ''}`}
              aria-pressed={importHorizon === 'today'}
              title="Today + overdue"
              onClick={() => setImportHorizon('today')}
            >
              Today
            </button>
            <button
              className={`seg__btn${importHorizon === 'tomorrow' ? ' is-on' : ''}`}
              aria-pressed={importHorizon === 'tomorrow'}
              title="Tomorrow + today + overdue"
              onClick={() => setImportHorizon('tomorrow')}
            >
              Tomorrow
            </button>
          </div>
        )}
        {todoistToken && (
          <button className="btn" onClick={refreshImport} disabled={importing}>↻ Todoist</button>
        )}
        {importing && <span className="toolbar__status">Importing…</span>}
        {igor.status !== 'idle' && (
          <span
            className={`toolbar__status igor igor--${igor.status}`}
            title={igor.lastPushAt
              ? `Plan sent to IGOR at ${new Date(igor.lastPushAt).toLocaleTimeString()}`
              : 'IGOR has not received today’s plan yet'}
          >
            {igor.status === 'offline' ? '● IGOR offline' : '● IGOR'}
          </span>
        )}
        {googleClientId && (
          <button className="btn" title="Refresh Google Calendar (birthdays + timed events)" onClick={() => void loadBirthdays()}>↻ Calendar</button>
        )}
        <button className="btn btn--primary" onClick={() => window.print()}>Print</button>
        {onOpenSettings && <button className="btn" onClick={onOpenSettings}>⚙ Settings</button>}
      </div>
      {importError && (
        <div className="no-print toolbar__error" role="alert">
          <span>{importError}</span>
          <button className="btn--icon btn--ghost" aria-label="Dismiss" onClick={dismissImportError}>✕</button>
        </div>
      )}
    </>
  );
}
