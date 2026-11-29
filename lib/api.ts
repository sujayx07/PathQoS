'use client';

import { useEffect, useRef, useState } from 'react';

export const API = process.env.NEXT_PUBLIC_PATHQOS_API ?? 'http://127.0.0.1:8000';
const TOKEN = process.env.NEXT_PUBLIC_PATHQOS_TOKEN ?? '';

export type Telemetry = {
  t: number;
  true_dl_mbps: number | null;
  estimate_mbps: number | null;
  shaper_mbps: number | null;
  probe_ms: number | null;
  call_p95_ms: number | null;
  dl_mbps: number;
  router_backlog_bytes: number;
  isp_backlog_bytes: number | null;
  verifying: boolean;
};

export type Intent = {
  id: string; device: string; goal: string; ttl_min: number; created: number; expires: number;
  state: string; reserved_mbps: number; decision: string; reason: string; remaining_s: number;
  history: [number, string][];
};

export type Flow = {
  id: string; proto: string; home_ip: string; home_port: number; remote_ip: string; remote_port: number;
  family: string; device: string; class: string; confidence: number | null; source: string;
  override: string | null; rate_down_mbps: number; rate_up_mbps: number; bytes: number; packets: number;
  first_seen: number; last_seen: number; system: boolean;
  history: { t: number; class: string; conf: number | null; source: string }[];
};

export type EventRow = {
  id: number; ts: number; type: string; component: string; intent_id: string | null;
  policy_id: string | null; detail: Record<string, unknown>;
};

export type Plan = {
  mode: string; rate_dl: number; rate_ul: number; intents: string[];
  classes?: Record<'dl' | 'ul', Record<string, { classid: string; prio: number; rate_mbps: number; ceil_mbps: number }>>;
};

export type ControllerState = {
  arm: string; started: number; uptime_s: number;
  estimator: { estimate_mbps: number; shaper_mbps: number; baseline_ms: number | null; last_delay_ms: number | null;
    state: string; last_reason: string; changes_per_min: number } | null;
  plan: Plan | null; verifying: boolean; intents: Intent[]; load_ratio: number; dl_mbps: number;
  cpu_pct: number | null; bottleneck: { dl_mbps: number | null; ul_mbps: number | null };
};

export type Scenario = {
  status: string; name?: string; title?: string; duration_s?: number; arm?: string; seed?: number;
  progress?: number; elapsed_s?: number; outdir?: string; metrics?: Record<string, unknown>;
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string>) };
  if (init?.json !== undefined) headers['Content-Type'] = 'application/json';
  if (init?.method && init.method !== 'GET') headers['X-PathQoS-Token'] = TOKEN;
  const res = await fetch(`${API}${path}`, {
    ...init, headers, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body, cache: 'no-store',
  });
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* not json */ }
    throw new ApiError(res.status, msg);
  }
  const ct = res.headers.get('content-type') ?? '';
  return (ct.includes('json') ? res.json() : res.text()) as Promise<T>;
}

/** Polls a GET endpoint. `data` stays null and `error` is set when the backend is unreachable. */
export function usePoll<T>(path: string | null, ms = 2000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    const load = () => api<T>(path)
      .then(d => { if (alive) { setData(d); setError(null); } })
      .catch(e => { if (alive) setError(e instanceof ApiError ? `${e.status}: ${e.message}` : 'controller unreachable'); });
    load();
    const id = ms > 0 ? setInterval(load, ms) : undefined;
    return () => { alive = false; if (id) clearInterval(id); };
  }, [path, ms, tick]);
  return { data, error, reload: () => setTick(t => t + 1) };
}

export type LiveState = {
  connected: boolean;
  telemetry: Telemetry[];
  state: ControllerState | null;
  events: EventRow[];
  scenario: Scenario | null;
  flowCount: number;
};

/** WebSocket feed from the controller. Keeps a rolling window of telemetry; reconnects on loss. */
export function useLive(windowS = 90): LiveState {
  const [live, setLive] = useState<LiveState>({ connected: false, telemetry: [], state: null, events: [], scenario: null, flowCount: 0 });
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    const connect = () => {
      ws = new WebSocket(API.replace(/^http/, 'ws') + '/ws');
      ws.onopen = () => setLive(l => ({ ...l, connected: true }));
      ws.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        setLive(l => {
          const tel = msg.telemetry && (!l.telemetry.length || msg.telemetry.t > l.telemetry[l.telemetry.length - 1].t)
            ? [...l.telemetry, msg.telemetry].filter((x: Telemetry) => x.t >= msg.telemetry.t - windowS)
            : l.telemetry;
          const seen = new Set(l.events.map(e => e.id));
          const evs = [...(msg.events as EventRow[]).filter(e => !seen.has(e.id)), ...l.events]
            .sort((a, b) => b.id - a.id).slice(0, 300);
          return { connected: true, telemetry: tel, state: msg.state, events: evs, scenario: msg.scenario, flowCount: msg.flows };
        });
      };
      ws.onclose = () => {
        setLive(l => ({ ...l, connected: false }));
        if (!closed) retry.current = setTimeout(connect, 1500);
      };
      ws.onerror = () => ws?.close();
    };
    connect();
    return () => { closed = true; if (retry.current) clearTimeout(retry.current); ws?.close(); };
  }, [windowS]);
  return live;
}

export const fmt = (v: number | null | undefined, digits = 1, unit = '') =>
  v === null || v === undefined || Number.isNaN(v) ? '—' : `${v.toFixed(digits)}${unit ? ` ${unit}` : ''}`;

export const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour12: false });
