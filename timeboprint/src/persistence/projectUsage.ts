import type { TodoistProjectDTO } from '../../shared/types.ts';

const STORAGE_KEY = 'timeboprint:project-usage';

export type ProjectUsageMap = Record<string, number>;

export function loadProjectUsage(): ProjectUsageMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: ProjectUsageMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function recordProjectUsage(projectId: string): ProjectUsageMap {
  if (!projectId) return loadProjectUsage();
  const current = loadProjectUsage();
  const next: ProjectUsageMap = { ...current, [projectId]: (current[projectId] ?? 0) + 1 };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

const byNameAlpha = (a: TodoistProjectDTO, b: TodoistProjectDTO) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export function partitionProjectsByUsage(
  projects: TodoistProjectDTO[],
  usage: ProjectUsageMap,
  maxFrequent = 5,
): { frequent: TodoistProjectDTO[]; rest: TodoistProjectDTO[] } {
  const used = projects
    .filter((p) => (usage[p.id] ?? 0) > 0)
    .sort((a, b) => {
      const diff = (usage[b.id] ?? 0) - (usage[a.id] ?? 0);
      return diff !== 0 ? diff : byNameAlpha(a, b);
    });

  const frequent = used.slice(0, maxFrequent).sort(byNameAlpha);
  const frequentIds = new Set(frequent.map((p) => p.id));
  const rest = projects.filter((p) => !frequentIds.has(p.id)).sort(byNameAlpha);

  return { frequent, rest };
}
