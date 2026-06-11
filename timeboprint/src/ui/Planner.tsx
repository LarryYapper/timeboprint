import { usePlanner } from '../store/usePlanner';
import { BlockView } from './BlockView';
import { Legend } from './Legend';
import { Tray } from './Tray';
import { numberTodoistTasks } from '../core/barcode';
import { layoutDay, type Segment } from '../core/layout';
import './planner.css';

const ROW_H = 34; // keep in sync with --row-h

export function Planner() {
  const doc = usePlanner((s) => s.doc);
  if (!doc) return null;
  const hours: number[] = [];
  for (let h = doc.startHour; h <= doc.endHour; h++) hours.push(h);
  const gridHeight = hours.length * ROW_H;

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

  return (
    <div className="stage">
      <div className="page">
        <div className="page__title">{doc.title}</div>
        <hr className="page__rule" />
        <div className="page__date"><span>Date</span><span className="blank" /><span>{doc.date.slice(0, 4)}</span></div>
        <div className="page__quote">{doc.quote}</div>

        <div className="colhead">
          {['00', '15', '30', '45'].map((c) => (
            <div key={c}>:{c}</div>
          ))}
        </div>

        <div className="grid" style={{ height: gridHeight }}>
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
                rowH={ROW_H}
                refNumber={refMap.get(b.id)}
              />
            ))}
          </div>
        </div>

        <Legend entries={legendRows} />
      </div>
      <Tray />
    </div>
  );
}
