import { Barcode } from './Barcode';
import { LEGEND_BAR_MM } from '../core/barcode';

export interface LegendRow { n: number; label: string; value: string; }

export function Legend({ entries }: { entries: LegendRow[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="legend">
      <div className="legend__title">Todoist tasks</div>
      {entries.map((e) => (
        <div className="legend__row" key={e.n}>
          <span className="legend__n">#{e.n}</span>
          <span className="legend__label">{e.label}</span>
          <Barcode value={e.value} heightMm={LEGEND_BAR_MM} />
        </div>
      ))}
    </div>
  );
}
