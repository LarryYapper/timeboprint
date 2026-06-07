import { describe, it, expect } from 'vitest';
import { selectForDay } from './todoistImport';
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
