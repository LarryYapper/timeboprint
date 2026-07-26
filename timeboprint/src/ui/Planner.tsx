import { usePlanner } from '../store/usePlanner';
import { BlockView } from './BlockView';
import { Legend } from './Legend';
import { Tray } from './Tray';
import { numberTodoistTasks } from '../core/barcode';
import { layoutDay, minutesFromPoint, type Segment } from '../core/layout';
import { fitPage } from '../core/pageFit';
import './planner.css';

export function Planner() {
  const doc = usePlanner((s) => s.doc);
  const dragPreview = usePlanner((s) => s.dragPreview);
  const birthdays = usePlanner((s) => s.birthdays);
  const select = usePlanner((s) => s.select);
  if (!doc) return null;
  const hours: number[] = [];
  for (let h = doc.startHour; h <= doc.endHour; h++) hours.push(h);
  const [yStr, mStr, dStr] = doc.date.split('-');

  const segsByBlock = new Map<string, Segment[]>();
  for (const s of layoutDay(doc.blocks, doc.startHour, doc.endHour)) {
    const arr = segsByBlock.get(s.blockId);
    if (arr) arr.push(s);
    else segsByBlock.set(s.blockId, [s]);
  }

  const taskRefs = numberTodoistTasks(doc.blocks);
  const refMap = new Map(taskRefs.map((t) => [t.id, t.n]));
  const legendRows = taskRefs.map((t) => {
    const b = doc.blocks.find((x) => x.id === t.id)!;
    return { n: t.n, label: b.label, value: b.sourceId! };
  });

  // Hour rows claim whatever the header and legend leave on the A4 sheet, so the
  // printed grid is as readable from a distance as one page allows.
  const fit = fitPage({
    hourCount: hours.length,
    legendEntries: legendRows.length,
    hasBirthdays: birthdays.length > 0,
  });
  const gridHeight = hours.length * fit.rowH;

  // Click an empty grid cell to open the block creator prefilled with that time.
  // The grid handles clicks that land inside it (see onGridClick); the stage-level
  // handler only clears selection for clicks elsewhere (page margins, tray, title).
  function onGridClick(e: React.MouseEvent) {
    // A click that started on a block is that block's own interaction, not a
    // request to create — leave it alone.
    if ((e.target as HTMLElement).closest('.block')) return;
    // First click on empty space just clears an existing selection (so clicking
    // away from a selected block still works); a click with nothing selected
    // opens the creator. This also keeps a drag-release from creating a block.
    const state = usePlanner.getState();
    if (state.selectedId) { state.select(null); return; }
    const d = state.doc;
    if (!d) return;
    const layer = document.querySelector('.blocks');
    if (!layer) return;
    const rect = layer.getBoundingClientRect();
    const startMin = minutesFromPoint(e.clientX, e.clientY, rect, d.startHour, d.endHour, fit.rowH);
    state.openCreator(startMin);
  }

  return (
    // Clicking margins/tray/title (anything that isn't a block and isn't the grid)
    // clears the selection so its delete cross / handles disappear (and never
    // print). Grid clicks are handled by onGridClick instead. Blocks stopPropagation
    // on pointerdown, so this only fires for "outside a block" clicks.
    <div className="stage" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('.grid')) select(null); }}>
      <div className="page" style={{ '--row-h': `${fit.rowH}px` } as React.CSSProperties}>
        <div className="page__title">{doc.title}</div>
        {birthdays.length > 0 && <div className="page__birthdays">🎂 {birthdays.join(' · ')}</div>}
        <hr className="page__rule" />
        <div className="page__date"><span>Date</span><span className="blank">{Number(dStr)}. {Number(mStr)}.</span><span>{yStr}</span></div>
        <div className="page__quote">{doc.quote}</div>

        <div className="colhead">
          {['00', '15', '30', '45'].map((c) => (
            <div key={c}>:{c}</div>
          ))}
        </div>

        <div className="grid" style={{ height: gridHeight }} onClick={onGridClick}>
          {hours.map((h) => (
            <div className="grid__row" key={h}>
              <div className="grid__hour">{h}</div>
              <div className="grid__cells">
                {[1, 2, 3].map((n) => (
                  <div key={`c${n}`} className="col" style={{ left: `${(n / 4) * 100}%` }} />
                ))}
              </div>
            </div>
          ))}

          <div className="blocks">
            {doc.blocks.map((b) => (
              <BlockView
                key={b.id}
                block={b}
                segments={segsByBlock.get(b.id) ?? []}
                startHour={doc.startHour}
                endHour={doc.endHour}
                rowH={fit.rowH}
                refNumber={refMap.get(b.id)}
              />
            ))}
            {dragPreview && layoutDay(
              [{ id: '__preview__', label: '', startMin: dragPreview.startMin,
                 endMin: dragPreview.startMin + dragPreview.durMin, colStart: 0, colSpan: 1,
                 color: '', source: 'manual' }],
              doc.startHour, doc.endHour,
            ).map((s, i) => (
              <div key={`pv${i}`} className="block block--preview" style={{
                position: 'absolute', top: s.rowIndex * fit.rowH + 1.5, height: fit.rowH - 3,
                left: `calc(${s.leftPct}% + 1.5px)`, width: `calc(${s.widthPct}% - 3px)`,
              }} />
            ))}
          </div>
        </div>

        <Legend entries={legendRows} barMm={fit.barMm} />
      </div>
      <Tray />
    </div>
  );
}
