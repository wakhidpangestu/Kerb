import { useEffect, useState } from 'react';

declare const __KERB_API_PROXY__: boolean;

export type TraceEvent = { id: string; event: string; txHash: string; blockNumber: string; gasUsed: string; compartment?: string; recipient?: string };
export type ApiState = { mode: 'static' } | { mode: 'live'; vault: string; trace: TraceEvent[]; at: number };

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path, { headers: { accept: 'application/json' } });
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('application/json')) throw new Error('unavailable');
  return (await r.json()) as T;
}

/**
 * Polls the owner's self-hosted API through the dev proxy (/kerb-api) when it is running.
 * Public endpoints only (/health, /api/trace/recent). /api/escalations needs the owner token, which this UI
 * never holds or bundles, so it is not called. Falls back to the static proof JSON.
 */
export function useOwnerApi(intervalMs = 15000): ApiState {
  const [state, setState] = useState<ApiState>({ mode: 'static' });
  useEffect(() => {
    if (!__KERB_API_PROXY__) return;
    let alive = true;
    const tick = async () => {
      try {
        const h = await getJson<{ ok: boolean; vault: string }>('/kerb-api/health');
        const trace = await getJson<TraceEvent[]>('/kerb-api/api/trace/recent');
        if (alive && h.ok) setState({ mode: 'live', vault: h.vault, trace: trace.slice(-8).reverse(), at: Date.now() });
      } catch {
        if (alive) setState({ mode: 'static' });
      }
    };
    void tick();
    const t = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [intervalMs]);
  return state;
}
