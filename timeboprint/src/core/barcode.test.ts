import { describe, it, expect } from 'vitest';
import { numberTodoistTasks } from './barcode';
import { createBlock, type Block } from './model';

const ID16 = '6X7rfFVPjhvv84XG';

function task(part: Partial<Block>): Block {
  return createBlock({
    label: 't', startMin: 9 * 60, endMin: 10 * 60,
    color: '#000', source: 'todoist', sourceId: ID16, ...part,
  });
}

describe('numberTodoistTasks', () => {
  it('numbers todoist+sourceId blocks by start time', () => {
    const later = task({ startMin: 14 * 60, endMin: 14 * 60 + 30 });
    const earlier = task({ startMin: 8 * 60, endMin: 8 * 60 + 30 });
    expect(numberTodoistTasks([later, earlier])).toEqual([
      { id: earlier.id, n: 1 },
      { id: later.id, n: 2 },
    ]);
  });

  it('ignores non-todoist blocks and todoist blocks without a sourceId', () => {
    const ok = task({ startMin: 9 * 60 });
    const manual = task({ source: 'manual', startMin: 8 * 60 });
    const cal = task({ source: 'calendar', startMin: 8 * 60 });
    const noId = task({ sourceId: undefined, startMin: 7 * 60 });
    expect(numberTodoistTasks([ok, manual, cal, noId])).toEqual([{ id: ok.id, n: 1 }]);
  });

  it('uses id as deterministic tiebreaker for equal start times', () => {
    const b = task({ id: 'b', startMin: 9 * 60 });
    const a = task({ id: 'a', startMin: 9 * 60 });
    expect(numberTodoistTasks([b, a])).toEqual([
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ]);
  });
});
