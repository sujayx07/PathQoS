'use client';

import { useState } from 'react';
import { Badge, Button, Card, Empty, Offline } from '@/components/ui';
import { api, ApiError, fmt, usePoll } from '@/lib/api';

type Info = {
  dependencies: { ok: boolean; items: { name: string; kind: string; status: string; package?: string }[]; system: Record<string, string | boolean> };
  watchdog: { healthy: boolean; heartbeat_age_s: number | null; timeout_s: number; age_s: number; pid: number } | null;
  database: { ok: boolean; path: string };
  controller: { running: boolean; arm: string | null; cpu_pct: number | null };
  api: { host: string; port: number; auth: boolean };
};
type Topo = { links: { a: string; b: string }[]; devices: Record<string, { ipv4: string; ipv6: string }>; bottleneck: { dl_mbps: number; ul_mbps: number }; emulated: boolean };

const GROUPS: [string, string[]][] = [
  ['Emulated link', ['link_dl_mbps', 'link_ul_mbps', 'modem_buffer_bytes', 'base_delay_ms']],
  ['Shaper bounds', ['min_rate_mbps', 'max_rate_mbps', 'shape_pct', 'static_rate_mbps', 'ul_shape_mbps', 'safe_rate_mbps']],
  ['Capacity estimator', ['probe_interval_ms', 'delay_thresh_ms', 'confirm_samples', 'dec_factor', 'inc_factor', 'inc_interval_ms', 'load_for_increase', 'cooldown_ms', 'hold_after_decrease_ms']],
  ['Classification', ['tau', 'classify_window_s', 'onset_mbps']],
  ['Intents & fairness', ['max_reserved_pct', 'bulk_floor_pct', 'max_ttl_min', 'max_leases', 'call_reserve_mbps', 'gaming_reserve_mbps']],
  ['Verification & safety', ['verify_window_s', 'noise_band_ms', 'watchdog_timeout_s', 'heartbeat_interval_s']],
];

export default function SystemPage() {
  const info = usePoll<Info>('/api/system/info', 3000);
  const topo = usePoll<Topo>('/api/topology', 5000);
  const settings = usePoll<Record<string, number | string>>('/api/settings', 0);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);

  const save = async () => {
    const changed: Record<string, number> = {};
    for (const [k, v] of Object.entries(edits)) if (settings.data && String(settings.data[k]) !== v) changed[k] = Number(v);
    if (!Object.keys(changed).length) { setNote('Nothing changed.'); return; }
    try { await api('/api/settings', { method: 'PUT', json: changed }); setNote(`Saved: ${Object.keys(changed).join(', ')}`); setEdits({}); settings.reload(); }
    catch (e) { setNote(e instanceof ApiError ? `Rejected by backend validation: ${e.message}` : 'controller unreachable'); }
  };

  const d = info.data;
  return (
    <div className="space-y-4">
      <Offline error={info.error} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Host" right={d && <Badge tone={d.dependencies.ok ? 'ok' : 'bad'}>{d.dependencies.ok ? 'all dependencies present' : 'missing dependencies'}</Badge>}>
          {!d ? <Empty>—</Empty> : (
            <div className="space-y-1 text-[12px]">
              {Object.entries(d.dependencies.system).map(([k, v]) => <Row key={k} k={k} v={String(v)} />)}
              <Row k="API" v={`${d.api.host}:${d.api.port} · token ${d.api.auth ? 'required' : 'not set'}`} />
              <Row k="Event database" v={d.database.ok ? d.database.path : 'unavailable'} />
            </div>
          )}
        </Card>
        <Card title="Kernel modules & tools">
          {!d ? <Empty>—</Empty> : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
              {d.dependencies.items.map(i => (
                <div key={i.name} className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px]">{i.name}</span>
                  <Badge tone={i.status === 'available' || i.status === 'loaded' ? 'ok' : 'bad'}>{i.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Processes">
          {!d ? <Empty>—</Empty> : (
            <div className="space-y-2 text-[12px]">
              <div className="flex items-center justify-between"><span>Controller ({d.controller.arm})</span><Badge tone={d.controller.running ? 'ok' : 'bad'}>{d.controller.running ? `running · CPU ${fmt(d.controller.cpu_pct, 1, '%')}` : 'stopped'}</Badge></div>
              <div className="flex items-center justify-between"><span>Watchdog (separate process)</span>
                {!d.watchdog || d.watchdog.age_s > 3 ? <Badge tone="bad">not running</Badge> : <Badge tone={d.watchdog.healthy ? 'ok' : 'bad'}>{d.watchdog.healthy ? `healthy · heartbeat ${fmt(d.watchdog.heartbeat_age_s, 2, 's')}` : 'heartbeat stale'}</Badge>}</div>
            </div>
          )}
        </Card>
      </div>

      <Card title="Testbed topology (emulated)">
        {!topo.data ? <Empty>—</Empty> : (
          <div className="text-[12px]">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              {['client (home devices)', 'router: nftables + HTB/CAKE', `ISP: tbf ${topo.data.bottleneck.dl_mbps} Mbps + deep buffer`, 'server + CDN'].map((n, i, arr) => (
                <span key={n} className="flex items-center gap-2"><span className="rounded-md border border-[var(--border-color)] bg-[var(--surface-soft)] px-2.5 py-1.5">{n}</span>{i < arr.length - 1 && <span className="text-[var(--text-secondary)]">→</span>}</span>
              ))}
            </div>
            <div className="mt-3 grid gap-x-6 gap-y-0.5 font-mono text-[11px] text-[var(--text-secondary)] md:grid-cols-3">
              {Object.entries(topo.data.devices).map(([n, a]) => <div key={n}>{n.padEnd(8)} {a.ipv4}  {a.ipv6}</div>)}
            </div>
            <p className="mt-2 text-[11px] text-[var(--text-secondary)]">PathQoS cannot see or control the ISP queue. It infers congestion from probe delay and delivered rate.</p>
          </div>
        )}
      </Card>

      <Card title="Settings (validated by the backend)" right={<div className="flex items-center gap-2">{note && <span className="text-[12px] text-[var(--text-secondary)]">{note}</span>}<Button tone="primary" onClick={save}>Save changes</Button></div>}>
        {!settings.data ? <Empty>—</Empty> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {GROUPS.map(([g, keys]) => (
              <div key={g}>
                <div className="mb-1.5 text-[12px] font-semibold">{g}</div>
                {keys.map(k => (
                  <label key={k} className="flex items-center justify-between gap-2 py-0.5 text-[12px]">
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">{k}</span>
                    <input className="w-24 rounded border border-[var(--border-color)] px-1.5 py-0.5 text-right tabular-nums" value={edits[k] ?? (settings.data?.[k] !== undefined ? String(settings.data[k]) : '')} onChange={e => setEdits({ ...edits, [k]: e.target.value })} />
                  </label>
                ))}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-3 border-b border-[var(--surface-soft)] py-1"><span className="text-[var(--text-secondary)]">{k}</span><span className="text-right font-medium">{v}</span></div>;
}
