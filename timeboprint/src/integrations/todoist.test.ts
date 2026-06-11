import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchAllTasks, fetchProjects, deleteTask, TodoistError } from './todoist';

afterEach(() => vi.restoreAllMocks());

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body } as unknown as Response;
}

describe('fetchAllTasks', () => {
  it('sends the bearer token and returns the results array', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ results: [{ id: 'a1', content: 'Task A' }], next_cursor: null }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const tasks = await fetchAllTasks('TOKEN123');

    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe('a1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/v1/tasks');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer TOKEN123' });
  });

  it('follows next_cursor pagination until exhausted', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: 'p1', content: 'A' }], next_cursor: 'CUR2' }))
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: 'p2', content: 'B' }], next_cursor: null }));
    vi.stubGlobal('fetch', fetchMock);

    const tasks = await fetchAllTasks('T');

    expect(tasks.map((t) => t.id)).toEqual(['p1', 'p2']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=CUR2');
  });

  it('throws TodoistError on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, false, 401)));
    await expect(fetchAllTasks('bad')).rejects.toBeInstanceOf(TodoistError);
  });

  it('throws TodoistError on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(fetchAllTasks('T')).rejects.toBeInstanceOf(TodoistError);
  });

  it('throws TodoistError when the response shape is unexpected', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ foo: 'bar' })));
    await expect(fetchAllTasks('T')).rejects.toBeInstanceOf(TodoistError);
  });
});

describe('fetchProjects', () => {
  it('hits the projects endpoint with the bearer token and returns results', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ results: [{ id: 'pr1', name: 'Inbox' }], next_cursor: null }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const projects = await fetchProjects('TOKEN123');

    expect(projects).toEqual([{ id: 'pr1', name: 'Inbox' }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/v1/projects');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer TOKEN123' });
  });

  it('follows next_cursor pagination', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: 'a', name: 'A' }], next_cursor: 'NX' }))
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: 'b', name: 'B' }], next_cursor: null }));
    vi.stubGlobal('fetch', fetchMock);

    const projects = await fetchProjects('T');

    expect(projects.map((p) => p.id)).toEqual(['a', 'b']);
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=NX');
  });

  it('throws TodoistError on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, false, 500)));
    await expect(fetchProjects('T')).rejects.toBeInstanceOf(TodoistError);
  });
});

describe('deleteTask', () => {
  it('sends a DELETE with the bearer token to the task endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 } as Response);
    vi.stubGlobal('fetch', fetchMock);

    await deleteTask('TOKEN123', 'task-9');

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/v1/tasks/task-9');
    expect((init as RequestInit).method).toBe('DELETE');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer TOKEN123' });
  });

  it('throws TodoistError on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 } as Response));
    await expect(deleteTask('bad', 'x')).rejects.toBeInstanceOf(TodoistError);
  });

  it('throws TodoistError on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(deleteTask('T', 'x')).rejects.toBeInstanceOf(TodoistError);
  });
});
