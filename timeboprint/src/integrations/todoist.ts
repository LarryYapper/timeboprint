const TASKS_URL = 'https://api.todoist.com/api/v1/tasks';
const PROJECTS_URL = 'https://api.todoist.com/api/v1/projects';

export interface TodoistTask {
  id: string;
  content: string;
  project_id?: string;
  due?: { date: string; datetime?: string };
  duration?: { amount: number; unit: 'minute' | 'hour' };
}

export interface TodoistProject {
  id: string;
  name: string;
}

export class TodoistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TodoistError';
  }
}

interface Page<T> {
  results: T[];
  next_cursor: string | null;
}

/**
 * Fetch every page of a Todoist v1 list endpoint, following cursor pagination.
 * Browser-direct call: Todoist v1 sends `Access-Control-Allow-Origin: *`, so a
 * Bearer token works WITHOUT `credentials` (wildcard CORS forbids credentialed requests).
 */
async function fetchAllPages<T>(token: string, baseUrl: string): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;

  do {
    const url = cursor ? `${baseUrl}?cursor=${encodeURIComponent(cursor)}` : baseUrl;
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
    const page = (await res.json()) as Page<T>;
    if (!Array.isArray(page.results)) {
      throw new TodoistError('Todoist returned an unexpected response.');
    }
    all.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);

  return all;
}

/** All active tasks for the account. */
export function fetchAllTasks(token: string): Promise<TodoistTask[]> {
  return fetchAllPages<TodoistTask>(token, TASKS_URL);
}

/** All projects for the account (used to resolve project names for exclusion). */
export function fetchProjects(token: string): Promise<TodoistProject[]> {
  return fetchAllPages<TodoistProject>(token, PROJECTS_URL);
}

/** Permanently delete a task in Todoist. Resolves on success (204), throws otherwise. */
export async function deleteTask(token: string, id: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${TASKS_URL}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new TodoistError('Could not reach Todoist. Check your connection.');
  }
  if (!res.ok) {
    throw new TodoistError(
      res.status === 401 || res.status === 403
        ? 'Todoist rejected the token. Check it in Settings.'
        : `Todoist delete failed (HTTP ${res.status}).`,
    );
  }
}
