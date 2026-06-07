import { describe, it, expect } from 'vitest';
import { selectForDay, mapTask } from './todoistImport';
import type { TodoistTask } from '../integrations/todoist';

const task = (id: string, date?: string): TodoistTask => ({
  id,
  content: id,
  due: date ? { date } : undefined,
});

describe('selectForDay', () => {
  const today = '2026-06-07';

  it('keeps tasks due on the planner date', () => {
    const out = selectForDay([task('a', '2026-06-07'), task('b', '2026-06-08')], '2026-06-07', today);
    expect(out.map((t) => t.id)).toEqual(['a']);
  });

  it('keeps overdue tasks only when the planner date is today', () => {
    const overdue = task('old', '2026-06-01');
    expect(selectForDay([overdue], '2026-06-07', today).map((t) => t.id)).toEqual(['old']);
    expect(selectForDay([overdue], '2026-06-10', today)).toEqual([]);
  });

  it('drops future tasks and tasks with no due date', () => {
    const out = selectForDay([task('future', '2026-06-09'), task('nodue')], '2026-06-07', today);
    expect(out).toEqual([]);
  });
});

const RANGE = { startHour: 6, endHour: 23 };

describe('mapTask', () => {
  it('places a timed in-range task on the grid with snapped start/end', () => {
    const t: TodoistTask = {
      id: 'x1', content: 'Standup',
      due: { date: '2026-06-07', datetime: '2026-06-07T09:08:00' },
    };
    const { block, place } = mapTask(t, RANGE);
    expect(place).toBe('grid');
    expect(block.startMin).toBe(9 * 60 + 15); // 09:08 snapped to 09:15
    expect(block.endMin).toBe(block.startMin + 30); // default duration
    expect(block.source).toBe('todoist');
    expect(block.sourceId).toBe('x1');
    expect(block.label).toBe('Standup');
  });

  it('honors duration in minutes and in hours', () => {
    const mins = mapTask(
      { id: 'm', content: 'm', due: { date: '2026-06-07', datetime: '2026-06-07T10:00:00' }, duration: { amount: 45, unit: 'minute' } },
      RANGE,
    );
    expect(mins.block.endMin - mins.block.startMin).toBe(45);

    const hrs = mapTask(
      { id: 'h', content: 'h', due: { date: '2026-06-07', datetime: '2026-06-07T10:00:00' }, duration: { amount: 2, unit: 'hour' } },
      RANGE,
    );
    expect(hrs.block.endMin - hrs.block.startMin).toBe(120);
  });

  it('sends a timed-but-out-of-range task to the tray', () => {
    const t: TodoistTask = {
      id: 'late', content: 'Late', due: { date: '2026-06-07', datetime: '2026-06-07T03:00:00' },
    };
    expect(mapTask(t, RANGE).place).toBe('tray');
  });

  it('sends an untimed (date-only) task to the tray with a default size', () => {
    const { block, place } = mapTask({ id: 'u', content: 'U', due: { date: '2026-06-07' } }, RANGE);
    expect(place).toBe('tray');
    expect(block.startMin).toBe(6 * 60);
    expect(block.endMin).toBe(6 * 60 + 30);
  });
});
