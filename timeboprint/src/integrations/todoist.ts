const BASE = 'https://api.todoist.com/api/v1/tasks';

export interface TodoistTask {
  id: string;
  content: string;
  due?: { date: string; datetime?: string };
  duration?: { amount: number; unit: 'minute' | 'hour' };
}

export class TodoistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TodoistError';
  }
}

interface TaskPage {
  results: TodoistTask[];
  next_cursor: string | null;
}

/**
 * Fetch every active task for the account, following cursor pagination.
 * Browser-direct call: Todoist v1 sends `Access-Control-Allow-Origin: *`, so a
 * Bearer token works WITHOUT `credentials` (wildcard CORS forbids credentialed requests).
 */
export async function fetchAllTasks(token: string): Promise<TodoistTask[]> {
  const all: TodoistTask[] = [];
  let cursor: string | null = null;

  do {
    const url = cursor ? `${BASE}?cursor=${encodeURIComponent(cursor)}` : BASE;
    let res: Response;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    } catch {
      throw new TodoistError('Could not reach Todoist. Check your connection.');
    }
    if (!res.ok) {
      throw new TodoistError(
        res.status === 401 || res.status === 403
          ? 'Todoist rejected the token. Check it in Settings.'
          : `Todoist request failed (HTTP ${res.status}).`,
      );
    }
    const page = (await res.json()) as TaskPage;
    if (!Array.isArray(page.results)) {
      throw new TodoistError('Todoist returned an unexpected response.');
    }
    all.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);

  return all;
}
