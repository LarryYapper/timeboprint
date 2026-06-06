import type { Block } from '../core/model';
import { usePlanner } from '../store/usePlanner';

interface Props { block: Block; startHour: number; rowH: number; totalMin: number; }

export function BlockView({ block, startHour, rowH }: Props) {
  const color = usePlanner((s) => s.colorMap[block.id] ?? block.color);
  const top = ((block.startMin - startHour * 60) / 60) * rowH;
  const height = ((block.endMin - block.startMin) / 60) * rowH;
  const left = (block.colStart / 4) * 100;
  const width = (block.colSpan / 4) * 100;
  return (
    <div
      style={{
        position: 'absolute', top, height, left: `${left}%`, width: `${width}%`,
        background: color, fontStyle: 'italic', fontSize: 12, overflow: 'hidden',
        boxSizing: 'border-box', padding: '1px 4px',
      }}
    >
      {block.label}
    </div>
  );
}
