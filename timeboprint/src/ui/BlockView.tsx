import type { Block } from '../core/model';
import { minutesFromPoint, type Segment } from '../core/layout';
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
  const selected = usePlanner((s) => s.selectedId === block.id);
  const select = usePlanner((s) => s.select);
  const move = usePlanner((s) => s.move);
  const resize = usePlanner((s) => s.resize);
  const edit = usePlanner((s) => s.edit);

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

  return (
    <>
      {segments.map((s, i) => {
        const height = rowH / s.laneCount;
        const top = s.rowIndex * rowH + s.lane * height;
        return (
          <div
            key={i}
            className="block"
            onPointerDown={(e) => startDrag('move', e)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              const next = window.prompt('Label', block.label);
              if (next != null) edit(block.id, { label: next });
            }}
            style={{
              position: 'absolute', top, height, left: `${s.leftPct}%`, width: `${s.widthPct}%`,
              background: color, overflow: 'hidden', boxSizing: 'border-box', cursor: 'move',
              outline: selected ? '2px solid var(--accent)' : 'none', outlineOffset: '-1px',
            }}
          >
            {s.isFirst && <span className="block__label">{block.label}</span>}
            {s.isFirst && block.source === 'todoist' && block.sourceId && refNumber != null && (
              <span className="block__ref">#{refNumber}</span>
            )}
            {selected && s.isFirst && (
              <div className="block__handle block__handle--start" onPointerDown={(e) => startDrag('start', e)} />
            )}
            {selected && s.isLast && (
              <div className="block__handle block__handle--end" onPointerDown={(e) => startDrag('end', e)} />
            )}
          </div>
        );
      })}
    </>
  );
}
