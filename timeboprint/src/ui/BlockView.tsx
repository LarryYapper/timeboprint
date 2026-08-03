import type { Block } from '../core/model';
import { labelBox, mergesRows, minutesFromPoint, type Segment } from '../core/layout';
import { readableInk } from '../core/colors';
import { usePlanner } from '../store/usePlanner';

interface Props {
  block: Block;
  segments: Segment[];
  startHour: number;
  endHour: number;
  rowH: number;
  refNumber?: number;
}

type Edge = 'move' | 'start' | 'end';

export function BlockView({ block, segments, startHour, endHour, rowH, refNumber }: Props) {
  const color = usePlanner((s) => s.colorMap[block.id] ?? block.color);
  const ink = readableInk(color);
  const selected = usePlanner((s) => s.selectedId === block.id);
  const select = usePlanner((s) => s.select);
  const move = usePlanner((s) => s.move);
  const resize = usePlanner((s) => s.resize);
  const edit = usePlanner((s) => s.edit);
  const complete = usePlanner((s) => s.completeTask);
  const remove = usePlanner((s) => s.remove);
  const del = usePlanner((s) => s.deleteFromTodoist);
  const token = usePlanner((s) => s.settings.todoistToken);

  function startDrag(edge: Edge, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    select(block.id);
    function onMove(ev: PointerEvent) {
      const layer = document.querySelector('.blocks');
      if (!layer) return;
      const rect = layer.getBoundingClientRect();
      const min = minutesFromPoint(ev.clientX, ev.clientY, rect, startHour, endHour, rowH);
      if (edge === 'move') move(block.id, { startMin: min, colStart: 0 });
      else if (edge === 'start') resize(block.id, { startMin: min });
      else resize(block.id, { endMin: min + 15 }); // include the quarter under the pointer
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  // Inset each segment so the thickened grid lines stay visible around it, framing
  // the block like the ruled cells of the paper sheet.
  const GAP = 1.5;
  // ...but a block's OWN consecutive full-width rows overlap by a hair instead, so
  // the inter-row line is covered and a multi-hour block reads as one big shape.
  const OVERLAP = 1.5;
  const byRow = new Map<number, Segment>();
  for (const s of segments) byRow.set(s.rowIndex, s);

  const lb = labelBox(segments, rowH);

  return (
    <>
      {segments.map((s, i) => {
        const height = rowH / s.laneCount;
        const base = s.rowIndex * rowH + s.lane * height;
        const mergeTop = mergesRows(byRow.get(s.rowIndex - 1), s);
        const mergeBottom = mergesRows(s, byRow.get(s.rowIndex + 1));
        const top = base + (mergeTop ? -OVERLAP : GAP);
        const bottom = base + height - (mergeBottom ? -OVERLAP : GAP);
        return (
          <div
            key={i}
            className={`block${mergeTop ? ' block--mtop' : ''}${mergeBottom ? ' block--mbot' : ''}`}
            onPointerDown={(e) => startDrag('move', e)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              const next = window.prompt('Label', block.label);
              if (next != null) edit(block.id, { label: next });
            }}
            style={{
              position: 'absolute', top, height: bottom - top,
              left: `calc(${s.leftPct}% + ${GAP}px)`, width: `calc(${s.widthPct}% - ${2 * GAP}px)`,
              background: color, overflow: 'hidden', boxSizing: 'border-box', cursor: 'move',
              outline: selected ? '2px solid var(--accent)' : 'none', outlineOffset: '-1px',
              '--print-color': color,
            } as React.CSSProperties}
          >
            {s.isFirst && !selected && block.source === 'todoist' && block.sourceId && refNumber != null && (
              <span className="block__ref" style={{ color: ink }}>#{refNumber}</span>
            )}
            {selected && s.isFirst && (
              <span className="block__actions" onPointerDown={(e) => e.stopPropagation()}>
                {block.source === 'todoist' && (
                  <button className="block__btn" aria-label={`Complete ${block.label}`} title="Complete"
                    onClick={() => complete(block.id)}>✓</button>
                )}
                <button className="block__btn" aria-label={`Delete ${block.label}`}
                  title={block.source === 'todoist' ? 'Remove from this sheet' : 'Delete block'}
                  onClick={() => remove(block.id)}>✕</button>
                {token && block.sourceId && block.source === 'todoist' && (
                  <button className="block__btn" aria-label={`Delete ${block.label} from Todoist`} title="Delete in Todoist"
                    onClick={() => del(block.id)}>🗑</button>
                )}
              </span>
            )}
            {/* Resize handles are always live, so grabbing an edge resizes the block
                directly (it selects on drag) — no need to click to select first. */}
            {s.isFirst && (
              <div className="block__handle block__handle--start" onPointerDown={(e) => startDrag('start', e)} />
            )}
            {s.isLast && (
              <div className="block__handle block__handle--end" onPointerDown={(e) => startDrag('end', e)} />
            )}
          </div>
        );
      })}
      {/* One label, centred in the block's largest solid rectangle rather than over
          all of its segments — a block that wraps past the hour is L-shaped, and the
          centre of that L falls outside the colour. pointer-events:none so the
          coloured segments underneath still receive the drag/click. */}
      {lb && (
        <div className="block__label-box" style={{
          position: 'absolute', top: lb.top, height: lb.height,
          left: `${lb.left}%`, width: `${lb.width}%`,
        }}>
          <span className="block__label" style={{ color: ink }}>{block.label}</span>
        </div>
      )}
    </>
  );
}
