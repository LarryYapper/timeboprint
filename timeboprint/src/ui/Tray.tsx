import { usePlanner } from '../store/usePlanner';
import { minutesFromPoint } from '../core/layout';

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
  const complete = usePlanner((s) => s.completeTask);
  const deleteFromTodoist = usePlanner((s) => s.deleteFromTodoist);
  const setDragPreview = usePlanner((s) => s.setDragPreview);
  const token = usePlanner((s) => s.settings.todoistToken);

  if (unscheduled.length === 0) return null;

  function onChipPointerDown(id: string, e: React.PointerEvent) {
    e.preventDefault();
    const dragged = unscheduled.find((b) => b.id === id);
    const durMin = dragged ? dragged.endMin - dragged.startMin : 15;
    const gridRect = () => document.querySelector('.blocks')?.getBoundingClientRect() ?? null;
    const inside = (ev: PointerEvent, r: DOMRect) =>
      ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    // Row height is budgeted per sheet by fitPage(), so measure it off the live
    // grid rather than assuming a fixed value.
    const rowHeight = (r: DOMRect) => r.height / (endHour - startHour + 1);

    function onMove(ev: PointerEvent) {
      const rect = gridRect();
      if (!rect || !inside(ev, rect)) { setDragPreview(null); return; }
      const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, startHour, endHour, rowHeight(rect));
      setDragPreview({ startMin, durMin }); // live ghost of where it will land
    }
    function onUp(ev: PointerEvent) {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDragPreview(null);
      const rect = gridRect();
      if (!rect || !inside(ev, rect)) return; // released outside the grid: keep in tray
      const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, startHour, endHour, rowHeight(rect));
      schedule(id, { startMin, colStart: 0 });
    }
    window.addEventListener('pointermove', onMove);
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
              <button
                aria-label={`Complete ${b.label}`}
                title="Complete"
                className="tray__btn tray__complete"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => complete(b.id)}
              >
                ✓
              </button>
              <button
                aria-label={`Hide ${b.label}`}
                title="Remove from this sheet"
                className="tray__btn tray__discard"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => discard(b.id)}
              >
                ✕
              </button>
              {token && b.source === 'todoist' && b.sourceId && (
                <button
                  aria-label={`Delete ${b.label} from Todoist`}
                  title="Delete in Todoist"
                  className="tray__btn tray__delete"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => deleteFromTodoist(b.id)}
                >
                  🗑
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
