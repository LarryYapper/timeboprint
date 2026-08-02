import { useEffect, useState } from 'react';
import { usePlanner } from '../store/usePlanner';
import { buildPlanPayload, pushPlan, DEFAULT_IGOR_HOST, type IgorPlan } from '../integrations/igor';

export type IgorStatus = 'idle' | 'syncing' | 'synced' | 'offline';

const DEBOUNCE_MS = 1500;
const REFRESH_MS = 5 * 60_000;

function todayISO(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Keeps IGOR's copy of today's plan current: pushes on load, after edits settle,
 * and every few minutes while the tab is open.
 *
 * There is no retry queue on purpose — every push carries the whole plan, so a
 * failed one costs nothing but freshness and the next trigger repairs it.
 */
export function useIgorSync(): { status: IgorStatus; lastPushAt: number | null } {
  const doc = usePlanner((s) => s.doc);
  const host = usePlanner((s) => s.settings.igorHost) || DEFAULT_IGOR_HOST;
  const [status, setStatus] = useState<IgorStatus>('idle');
  const [lastPushAt, setLastPushAt] = useState<number | null>(null);

  // Serializing the payload gives the effect a value-equality key, so re-renders
  // that leave the plan unchanged don't re-push, while any real edit restarts the
  // debounce below.
  const plan = buildPlanPayload(doc, todayISO());
  const key = plan ? JSON.stringify(plan) : null;

  useEffect(() => {
    if (!key) { setStatus('idle'); return; }
    let cancelled = false;

    const send = async () => {
      setStatus('syncing');
      try {
        await pushPlan(JSON.parse(key) as IgorPlan, host);
        if (!cancelled) { setStatus('synced'); setLastPushAt(Date.now()); }
      } catch {
        if (!cancelled) setStatus('offline');   // device asleep or off the LAN
      }
    };

    const debounce = setTimeout(() => void send(), DEBOUNCE_MS);
    const refresh = setInterval(() => void send(), REFRESH_MS);
    return () => { cancelled = true; clearTimeout(debounce); clearInterval(refresh); };
  }, [key, host]);

  return { status, lastPushAt };
}
