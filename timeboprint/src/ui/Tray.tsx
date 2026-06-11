import { usePlanner } from '../store/usePlanner';
import { minutesFromPoint } from '../core/layout';

const ROW_H = 34; // keep in sync with --row-h in planner.css (and Planner.tsx)

/**
 * Screen-only panel of imported-but-unplaced tasks. Each chip can be dragged onto
 * the grid: on pointer release over the `.blocks` layer we map the point to a start
 * time (row → hour, x → quarter) and hand it to the store. ✕ drops the task from this
 * sheet only; 🗑 deletes it in Todoist.
 */
export function Tray() {
  const unscheduled = usePlanner((s) => s.doc?.unscheduled ?? []);
  const startHour = usePlanner((s) => s.doc?.startHour ?? 0);
  const endHour = usePlanner((s) => s.doc?.endHour ?? 23);
  const schedule = usePlanner((s) => s.scheduleFromTray);
  const discard = usePlanner((s) => s.discardFromTray);
  const deleteFromTodoist = usePlanner((s) => s.deleteFromTodoist);
  const token = usePlanner((s) => s.settings.todoistToken);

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
      const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, startHour, endHour, ROW_H);
      schedule(id, { startMin, colStart: 0 });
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
            <span className="tray__actions">
              {token && b.source === 'todoist' && b.sourceId && (
                <button
                  aria-label={`Delete ${b.label} from Todoist`}
                  title="Delete in Todoist"
                  className="tray__delete"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => deleteFromTodoist(b.id)}
                >
                  🗑
                </button>
              )}
              <button
                aria-label={`Discard ${b.label}`}
                title="Remove from this sheet"
                className="tray__discard"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => discard(b.id)}
              >
                ✕
              </button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
