import { usePlanner } from '../store/usePlanner';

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
  const addManualBlock = usePlanner((s) => s.addManualBlock);
  const remove = usePlanner((s) => s.remove);
  const selectedId = usePlanner((s) => s.selectedId);
  if (!doc) return null;

  return (
    <div className="toolbar no-print" style={{ display: 'flex', gap: 8, padding: 8, alignItems: 'center' }}>
      <button aria-label="Previous day" onClick={() => openDate(addDays(doc.date, -1))}>◀</button>
      <input type="date" value={doc.date} onChange={(e) => openDate(e.target.value)} />
      <button aria-label="Next day" onClick={() => openDate(addDays(doc.date, 1))}>▶</button>
      <button onClick={() => addManualBlock({ startMin: doc.startHour * 60, colStart: 0 })}>Add block</button>
      <button disabled={!selectedId} onClick={() => selectedId && remove(selectedId)}>Delete</button>
      <button onClick={() => window.print()}>Print</button>
      {onOpenSettings && <button onClick={onOpenSettings}>⚙ Settings</button>}
    </div>
  );
}
