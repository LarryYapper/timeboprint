const TASKS_URL = 'https://api.todoist.com/api/v1/tasks';
const PROJECTS_URL = 'https://api.todoist.com/api/v1/projects';
const SYNC_URL = 'https://api.todoist.com/api/v1/sync';
const USER_URL = 'https://api.todoist.com/api/v1/user';

export interface TodoistTask {
  id: string;
  content: string;
  project_id?: string;
  due?: { date: string; datetime?: string };
  duration?: { amount: number; unit: 'minute' | 'hour' };
  responsible_uid?: string | null; // assignee in shared projects (v1 field)
  assignee_id?: string | null;     // REST-v2 alias, kept as a fallback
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

/**
 * The signed-in user's id, needed to keep only tasks assigned to me in shared
 * projects. Best-effort: any failure (network, schema, CORS) resolves to null so
 * import still works — callers then simply skip the assignee filter.
 */
export async function fetchUserId(token: string): Promise<string | null> {
  const auth = { Authorization: `Bearer ${token}` };
  // 1) Unified user endpoint, if available.
  try {
    const res = await fetch(USER_URL, { headers: auth });
    if (res.ok) {
      const d = (await res.json()) as { id?: string | number; user?: { id?: string | number } };
      const id = d.id ?? d.user?.id;
      if (id != null) return String(id);
    }
  } catch { /* fall through to sync */ }
  // 2) Sync endpoint's user resource.
  try {
    const res = await fetch(SYNC_URL, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `sync_token=*&resource_types=${encodeURIComponent('["user"]')}`,
    });
    if (res.ok) {
      const d = (await res.json()) as { user?: { id?: string | number } };
      if (d.user?.id != null) return String(d.user.id);
    }
  } catch { /* ignore */ }
  return null;
}

/** Mark a task complete in Todoist (POST …/close). Resolves on success, throws otherwise. */
export async function closeTask(token: string, id: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${TASKS_URL}/${encodeURIComponent(id)}/close`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new TodoistError('Could not reach Todoist. Check your connection.');
  }
  if (!res.ok) {
    throw new TodoistError(
      res.status === 401 || res.status === 403
        ? 'Todoist rejected the token. Check it in Settings.'
        : `Todoist complete failed (HTTP ${res.status}).`,
    );
  }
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
