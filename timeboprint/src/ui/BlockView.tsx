import { useRef } from 'react';
import type { Block } from '../core/model';
import { usePlanner } from '../store/usePlanner';
import { Barcode } from './Barcode';
import { MIN_INLINE_BAR_MM } from '../core/barcode';

interface Props {
  block: Block;
  startHour: number;
  rowH: number;
  totalMin: number;
  barcodeInline?: boolean;
  refNumber?: number;
}

type Mode = 'move' | 'n' | 's' | 'e' | 'w';

export function BlockView({ block, startHour, rowH, barcodeInline, refNumber }: Props) {
  const color = usePlanner((s) => s.colorMap[block.id] ?? block.color);
  const selected = usePlanner((s) => s.selectedId === block.id);
  const select = usePlanner((s) => s.select);
  const move = usePlanner((s) => s.move);
  const resize = usePlanner((s) => s.resize);
  const edit = usePlanner((s) => s.edit);
  const ref = useRef<HTMLDivElement>(null);

  const top = ((block.startMin - startHour * 60) / 60) * rowH;
  const height = ((block.endMin - block.startMin) / 60) * rowH;
  const left = (block.colStart / 4) * 100;
  const width = (block.colSpan / 4) * 100;

  function startDrag(mode: Mode, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    select(block.id);
    const startX = e.clientX, startY = e.clientY;
    const cellW = (ref.current?.parentElement?.clientWidth ?? 1) / 4;
    const origin = { ...block };

    function onMove(ev: PointerEvent) {
      const dMin = ((ev.clientY - startY) / rowH) * 60;
      const dCol = Math.round((ev.clientX - startX) / cellW);
      if (mode === 'move') {
        move(block.id, { startMin: origin.startMin + dMin, colStart: origin.colStart + dCol });
      } else if (mode === 'n') {
        resize(block.id, { startMin: origin.startMin + dMin });
      } else if (mode === 's') {
        resize(block.id, { endMin: origin.endMin + dMin });
      } else if (mode === 'e') {
        resize(block.id, { colSpan: origin.colSpan + dCol });
      } else if (mode === 'w') {
        resize(block.id, { colStart: origin.colStart + dCol, colSpan: origin.colSpan - dCol });
      }
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const handle = (cursor: string, extra: React.CSSProperties): React.CSSProperties => ({
    position: 'absolute', cursor, ...extra,
  });

  return (
    <div
      ref={ref}
      onPointerDown={(e) => startDrag('move', e)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const next = window.prompt('Label', block.label);
        if (next != null) edit(block.id, { label: next });
      }}
      style={{
        position: 'absolute', top, height, left: `${left}%`, width: `${width}%`,
        background: color, fontStyle: 'italic', fontSize: 12, overflow: 'hidden',
        boxSizing: 'border-box', padding: '1px 4px', cursor: 'move',
        outline: selected ? '2px solid #111' : 'none',
      }}
    >
      {block.label}
      {block.source === 'todoist' && block.sourceId && barcodeInline && (
        <div
          className="block__barcode"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: '#fff', lineHeight: 0 }}
        >
          <Barcode value={block.sourceId} heightMm={MIN_INLINE_BAR_MM} />
        </div>
      )}
      {block.source === 'todoist' && block.sourceId && !barcodeInline && refNumber != null && (
        <span
          className="block__ref"
          style={{ position: 'absolute', top: 0, right: 2, fontSize: 10, fontWeight: 700 }}
        >
          #{refNumber}
        </span>
      )}
      {selected && (
        <>
          <div onPointerDown={(e) => startDrag('n', e)} style={handle('ns-resize', { top: 0, left: 0, right: 0, height: 5 })} />
          <div onPointerDown={(e) => startDrag('s', e)} style={handle('ns-resize', { bottom: 0, left: 0, right: 0, height: 5 })} />
          <div onPointerDown={(e) => startDrag('w', e)} style={handle('ew-resize', { top: 0, bottom: 0, left: 0, width: 5 })} />
          <div onPointerDown={(e) => startDrag('e', e)} style={handle('ew-resize', { top: 0, bottom: 0, right: 0, width: 5 })} />
        </>
      )}
    </div>
  );
}
