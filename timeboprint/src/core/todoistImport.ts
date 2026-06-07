import type { TodoistTask } from '../integrations/todoist';

/**
 * Keep a task when its due date equals plannerDate, or — only when plannerDate is
 * today — when its due date is before today (overdue). Tasks with no due date are dropped.
 * Dates are compared as YYYY-MM-DD strings (lexical compare is correct for that format).
 */
export function selectForDay(
  tasks: TodoistTask[],
  plannerDate: string,
  today: string,
): TodoistTask[] {
  return tasks.filter((t) => {
    const due = t.due?.date;
    if (!due) return false;
    if (due === plannerDate) return true;
    if (plannerDate === today && due < today) return true; // overdue, on today's page
    return false;
  });
}
