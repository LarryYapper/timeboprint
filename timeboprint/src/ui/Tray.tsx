import { usePlanner } from '../store/usePlanner';

const ROW_H = 34; // keep in sync with --row-h in planner.css (and Planner.tsx)

/**
 * Screen-only panel of imported-but-unplaced tasks. Each chip can be dragged onto
 * the grid: on pointer release over the `.blocks` layer we invert its geometry to a
 * startMin/colStart and hand it to the store. A discard control drops a task.
 */
export function Tray() {
  const unscheduled = usePlanner((s) => s.doc?.unscheduled ?? []);
  const startHour = usePlanner((s) => s.doc?.startHour ?? 0);
  const schedule = usePlanner((s) => s.scheduleFromTray);
  const discard = usePlanner((s) => s.discardFromTray);

  if (unscheduled.length === 0) return null;

  function onChipPointerDown(id: string, e: React.PointerEvent) {
    e.preventDefault();
    function onUp(ev: PointerEvent) {
      window.removeEventListener('pointerup', onUp);
      const layer = document.querySelector('.blocks');
      if (!layer) return;
      const rect = layer.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) {
        return; // released outside the grid: leave the task in the tray
      }
      const startMin = startHour * 60 + ((ev.clientY - rect.top) / ROW_H) * 60;
      const colStart = Math.floor(((ev.clientX - rect.left) / rect.width) * 4);
      schedule(id, { startMin, colStart });
    }
    window.addEventListener('pointerup', onUp);
  }

  return (
    <div className="tray no-print">
      <div className="tray__title">Unscheduled ({unscheduled.length}) — drag onto the grid</div>
      <div className="tray__chips">
        {unscheduled.map((b) => (
          <div key={b.id} className="tray__chip" onPointerDown={(e) => onChipPointerDown(b.id, e)}>
            <span className="tray__label">{b.label}</span>
            <button
              aria-label={`Discard ${b.label}`}
              className="tray__discard"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => discard(b.id)}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
