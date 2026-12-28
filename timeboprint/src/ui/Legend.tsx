import { Barcode } from './Barcode';
import { LEGEND_BAR_MM } from '../core/barcode';
import { useT } from '../i18n';

export interface LegendRow { n: number; label: string; value: string; }

interface Props {
  entries: LegendRow[];
  /** Barcode height, budgeted against the page by fitPage(); defaults to the roomy size. */
  barMm?: number;
}

export function Legend({ entries, barMm = LEGEND_BAR_MM }: Props) {
  const { t } = useT();
  if (entries.length === 0) return null;
  return (
    <div className="legend">
      <div className="legend__title">{t.todoistTasksHeading}</div>
      <div className="legend__items">
        {entries.map((e) => (
          <div className="legend__row" key={e.n}>
            <span className="legend__n">#{e.n}</span>
            <span className="legend__label">{e.label}</span>
            <Barcode value={e.value} heightMm={barMm} />
          </div>
        ))}
      </div>
    </div>
  );
}
