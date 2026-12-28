export interface LegacySnapshot {
  settings?: Record<string, unknown>;
  days: Record<string, Record<string, unknown>>;
  dayCount: number;
  hasSettings: boolean;
}

export function inspectLegacyLocalStorage(): LegacySnapshot {
  const days: Record<string, Record<string, unknown>> = {};
  let settings: Record<string, unknown> | undefined;

  try {
    const rawSettings = localStorage.getItem('settings');
    if (rawSettings) {
      settings = JSON.parse(rawSettings) as Record<string, unknown>;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith('day:')) continue;
      const date = key.slice(4);
      const rawDay = localStorage.getItem(key);
      if (rawDay) {
        days[date] = JSON.parse(rawDay) as Record<string, unknown>;
      }
    }
  } catch {
    // Ignore malformed localStorage entries
  }

  return {
    settings,
    days,
    dayCount: Object.keys(days).length,
    hasSettings: Boolean(settings),
  };
}
