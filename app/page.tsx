'use client';

import { useEffect, useMemo, useState } from 'react';
import { Play, Square, ShieldAlert, Skull, Zap } from 'lucide-react';
import { useLiveCtx } from '@/components/shell';
import { TimeChart } from '@/components/charts';
import { Badge, Button, Card, CLASS_COLORS, Empty, Offline, Stat } from '@/components/ui';
import { api, ApiError, clock, fmt, usePoll, type Flow, type Intent } from '@/lib/api';

const ARMS = ['fifo', 'static-cake', 'adaptive-cake', 'rules', 'pathqos'];
const DEVICES = ['laptop', 'tv-1', 'tv-2', 'tv-3', 'console', 'desktop'];
const GOALS = ['work-call', 'gaming', 'streaming'];
const CLASSES = ['call', 'gaming', 'streaming', 'bulk', 'unknown'];

export default function Console() {
  const live = useLiveCtx();
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ tone: 'ok', text: ok }); }
    catch (e) { setMsg({ tone: 'bad', text: e instanceof ApiError ? e.message : 'controller unreachable' }); }
  };

  const t0 = live.telemetry[0]?.t ?? 0;
  const data = useMemo(() => live.telemetry.map(x => ({ ...x, x: x.t - t0 })), [live.telemetry, t0]);
  const last = live.telemetry[live.telemetry.length - 1];
  const s = live.state;

  return (
    <div className="space-y-4">
      <Offline error={live.connected ? null : 'WebSocket closed'} />
      {msg && (
        <div className={`rounded-md border px-3 py-2 text-[12px] ${msg.tone === 'ok' ? 'border-[#BFE6DF] bg-[#E3F5F2] text-[#0B7A6B]' : 'border-[#F4C7C2] bg-[#FCE9E7] text-[#8E2D26]'}`}>
          {msg.text} <button className="ml-2 underline" onClick={() => setMsg(null)}>dismiss</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="Line rate (emulated)" value={fmt(last?.true_dl_mbps, 0, 'Mbps')} sub="tbf ground truth" />
        <Stat label="Estimated capacity" value={fmt(last?.estimate_mbps, 1, 'Mbps')} sub={s?.estimator?.state ?? 'not adaptive in this arm'} />
        <Stat label="Shaper rate" value={fmt(last?.shaper_mbps, 1, 'Mbps')} sub={s?.plan?.mode ?? '—'} />
        <Stat label="Interactive delay" value={fmt(last?.probe_ms, 1, 'ms')} sub="probe, one-way"
          tone={last?.probe_ms == null ? undefined : last.probe_ms < 30 ? 'ok' : last.probe_ms < 100 ? 'warn' : 'bad'} />
        <Stat label="Call p95 (1 s)" value={fmt(last?.call_p95_ms, 1, 'ms')} sub="during a scenario"
          tone={last?.call_p95_ms == null ? undefined : last.call_p95_ms < 50 ? 'ok' : last.call_p95_ms < 100 ? 'warn' : 'bad'} />
        <Stat label="Download throughput" value={fmt(last?.dl_mbps, 1, 'Mbps')} sub={`load ${fmt((s?.load_ratio ?? 0) * 100, 0, '%')} of shaper`} />
        <Stat label="Modem queue" value={last?.isp_backlog_bytes == null ? '—' : `${(last.isp_backlog_bytes / 1000).toFixed(0)} KB`} sub="emulated ISP buffer" />
        <Stat label="Controller CPU" value={fmt(s?.cpu_pct, 1, '%')} sub={`${live.flowCount} flows tracked`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Capacity: emulated line vs estimate vs shaper" right={<span className="text-[11px] text-[var(--text-secondary)]">last 90 s, live</span>}>
          {data.length < 2 ? <Empty>Waiting for telemetry…</Empty> :
            <TimeChart data={data} unit="Mbps" series={[
              { key: 'true_dl_mbps', name: 'line rate (emulated)', color: '#17233B', width: 2.2 },
              { key: 'estimate_mbps', name: 'estimate', color: '#7C5CBF', dash: '5 3' },
              { key: 'shaper_mbps', name: 'shaper', color: '#315CE8' },
              { key: 'dl_mbps', name: 'delivered', color: '#0F9D8A', width: 1.2 },
            ]} />}
        </Card>
        <Card title="Delay: interactive probe and call" right={<span className="text-[11px] text-[var(--text-secondary)]">one-way, shared host clock</span>}>
          {data.length < 2 ? <Empty>Waiting for telemetry…</Empty> :
            <TimeChart data={data} unit="ms" refLine={{ y: 100, label: 'call playout deadline 100 ms' }} series={[
              { key: 'probe_ms', name: 'probe median', color: '#315CE8' },
              { key: 'call_p95_ms', name: 'call p95', color: '#D94F45' },
            ]} />}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <ScenarioPanel act={act} />
        <IntentPanel act={act} />
        <VerifyPanel />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><FlowTable act={act} /></div>
        <AllocationPanel />
      </div>
    </div>
  );
}

type Act = (fn: () => Promise<unknown>, ok: string) => Promise<void>;

function ScenarioPanel({ act }: { act: Act }) {
  const live = useLiveCtx();
  const { data: scenarios } = usePoll<{ name: string; title: string; duration_s: number }[]>('/api/scenarios', 0);
  const [name, setName] = useState('s2_wan_drop');
  const sc = live.scenario;
  const running = sc?.status === 'running';
  return (
    <Card title="Scenario & testbed controls">
      <div className="space-y-3 text-[12px]">
        <div className="flex gap-2">
          <select className="min-w-0 flex-1 rounded-md border border-[var(--border-color)] bg-white px-2 py-1.5" value={name} onChange={e => setName(e.target.value)} disabled={running}>
            {(scenarios ?? []).map(s => <option key={s.name} value={s.name}>{s.title} ({s.duration_s}s)</option>)}
          </select>
          {running
            ? <Button tone="danger" onClick={() => act(() => api('/api/scenarios/stop', { method: 'POST' }), 'Scenario stopped')}><Square size={13} />Stop</Button>
            : <Button tone="primary" onClick={() => act(() => api('/api/scenarios/run', { method: 'POST', json: { name, seed: 1 } }), `Started ${name}`)}><Play size={13} />Run</Button>}
        </div>
        {sc && sc.status !== 'idle' && (
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-[var(--text-secondary)]">
              <span>{sc.title} · arm {sc.arm} · seed {sc.seed}</span><span>{sc.status} {sc.elapsed_s ? `${sc.elapsed_s.toFixed(0)} s` : ''}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded bg-[var(--surface-soft)]"><div className="h-full bg-[var(--cobalt)] transition-all" style={{ width: `${(sc.progress ?? 0) * 100}%` }} /></div>
            {sc.status === 'finished' && sc.metrics && <ScenarioResult m={sc.metrics} />}
          </div>
        )}
        <div>
          <div className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">Control arm (restarts the controller)</div>
          <div className="flex flex-wrap gap-1">
            {ARMS.map(a => (
              <Button key={a} tone={live.state?.arm === a ? 'primary' : 'default'} disabled={running}
                onClick={() => act(() => api('/api/arm', { method: 'POST', json: { arm: a } }), `Switched to ${a}`)}>{a}</Button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">Emulated line rate</div>
          <div className="flex flex-wrap gap-1">
            {[100, 50, 20, 10].map(r => (
              <Button key={r} onClick={() => act(() => api('/api/link', { method: 'POST', json: { dl_mbps: r } }), `Line set to ${r} Mbps (emulated)`)}><Zap size={12} />{r} Mbps</Button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">Fault injection</div>
          <div className="flex flex-wrap gap-1">
            <Button tone="danger" onClick={() => act(() => api('/api/faults/invalid-rate', { method: 'POST' }), 'Injected out-of-bounds rate: expect rejection')}><ShieldAlert size={13} />Invalid rate</Button>
            <Button tone="danger" onClick={() => act(() => api('/api/faults/bad-rate', { method: 'POST' }), 'Injected bad shaper rate: expect rollback if there is load')}><ShieldAlert size={13} />Bad rate</Button>
            <Button tone="danger" onClick={() => act(() => api('/api/faults/kill-controller', { method: 'POST' }), 'Controller killed: watchdog should restore and restart it')}><Skull size={13} />Kill controller</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function ScenarioResult({ m }: { m: Record<string, unknown> }) {
  const rows: [string, string][] = [
    ['call_p95_ms', 'Call p95 (ms)'], ['call_late_pct', 'Late call packets (%)'], ['drop_late_pct', 'Late during drop (%)'],
    ['recovery_s', 'Recovery (s)'], ['game_rtt_p95_ms', 'Game p95 RTT (ms)'], ['tv_min_mbps', 'Lowest TV (Mbps)'],
    ['bulk_mbps', 'Bulk (Mbps)'], ['voice_mos', 'Voice MOS (est.)'],
  ];
  const shown = rows.filter(([k]) => k in m);
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-md bg-[var(--surface-soft)] p-2 text-[11px]">
      {shown.map(([k, l]) => <div key={k} className="flex justify-between"><span>{l}</span><b className="tabular-nums">{m[k] == null ? 'did not recover' : Number(m[k]).toFixed(2)}</b></div>)}
    </div>
  );
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => { const id = setInterval(() => setNow(Date.now() / 1000), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

function IntentPanel({ act }: { act: Act }) {
  const live = useLiveCtx();
  const now = useNow();
  const [device, setDevice] = useState('laptop');
  const [goal, setGoal] = useState('work-call');
  const [ttl, setTtl] = useState(1);
  const intents: Intent[] = live.state?.intents ?? [];
  const classifying = live.state?.arm === 'rules' || live.state?.arm === 'pathqos';
  return (
    <Card title="Intent leases" right={<span className="text-[11px] text-[var(--text-secondary)]">Requested → Validated → Active → Expired / Revoked</span>}>
      {!classifying && <div className="mb-2 text-[11px] text-[var(--amber)]">The {live.state?.arm} arm has no intents. Switch to rules or pathqos.</div>}
      <div className="flex flex-wrap items-end gap-2 text-[12px]">
        <label className="flex flex-col gap-0.5"><span className="text-[11px] text-[var(--text-secondary)]">Device</span>
          <select className="rounded-md border border-[var(--border-color)] bg-white px-2 py-1.5" value={device} onChange={e => setDevice(e.target.value)}>{DEVICES.map(d => <option key={d}>{d}</option>)}</select></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11px] text-[var(--text-secondary)]">Goal</span>
          <select className="rounded-md border border-[var(--border-color)] bg-white px-2 py-1.5" value={goal} onChange={e => setGoal(e.target.value)}>{GOALS.map(g => <option key={g}>{g}</option>)}</select></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11px] text-[var(--text-secondary)]">TTL (min)</span>
          <select className="rounded-md border border-[var(--border-color)] bg-white px-2 py-1.5" value={ttl} onChange={e => setTtl(Number(e.target.value))}>{[1, 5, 15, 45, 120].map(m => <option key={m} value={m}>{m}</option>)}</select></label>
        <Button tone="primary" disabled={!classifying}
          onClick={() => act(() => api<Intent>('/api/intents', { method: 'POST', json: { device, goal, ttl_min: ttl } }).then(i => {
            if (i.state === 'rejected') throw new ApiError(409, `Rejected: ${i.reason}`);
          }), `Lease requested: ${goal} for ${device}, ${ttl} min`)}>Request</Button>
      </div>
      <div className="mt-3 space-y-1.5">
        {intents.length === 0 && <Empty>No leases yet.</Empty>}
        {intents.slice(0, 6).map(i => {
          const left = Math.max(0, i.expires - now);
          return (
            <div key={i.id} className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-color)] px-2.5 py-1.5 text-[12px]">
              <div className="min-w-0">
                <div className="font-medium">{i.id} · {i.goal} · {i.device}</div>
                <div className="truncate text-[11px] text-[var(--text-secondary)]" title={i.reason}>{i.reason}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {i.state === 'active' && <span className="font-mono text-[13px] tabular-nums">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(Math.floor(left % 60)).padStart(2, '0')}</span>}
                <Badge tone={i.state === 'active' ? 'ok' : i.state === 'rejected' ? 'bad' : i.decision === 'downgraded' ? 'warn' : 'muted'}>{i.state}{i.decision === 'downgraded' ? ' (downgraded)' : ''}</Badge>
                {i.state === 'active' && <Button onClick={() => act(() => api(`/api/intents/${i.id}`, { method: 'DELETE' }), `Revoked ${i.id}`)}>Revoke</Button>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

const STEP_LABEL: Record<string, string> = {
  snapshot: 'Snapshot', apply: 'Apply', readback: 'Read back', verify: 'Verify', committed: 'Commit', rolled_back: 'Roll back', rejected: 'Rejected by shield',
};

function VerifyPanel() {
  const live = useLiveCtx();
  const { data: hist } = usePoll<{ policy_id: string; reason: string; outcome: string; steps: { step: string; ok: boolean; t: number }[] }[]>('/api/policies/history', 1500);
  const { data: sys } = usePoll<{ watchdog: { healthy: boolean; heartbeat_age_s: number | null; timeout_s: number; age_s: number; last_restore: unknown } | null }>('/api/system/info', 2000);
  const v = hist?.[0];
  const wd = sys?.watchdog;
  const wdLive = wd && wd.age_s < 3;
  return (
    <Card title="Verification & recovery">
      {!v ? <Empty>No policy change verified yet. Create an intent or inject a fault.</Empty> : (
        <div className="text-[12px]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="truncate font-medium" title={v.reason}>{v.reason}</span>
            <Badge tone={v.outcome === 'committed' ? 'ok' : v.outcome === 'rolled_back' ? 'warn' : v.outcome === 'rejected' ? 'bad' : 'info'}>{v.outcome ?? 'verifying'}</Badge>
          </div>
          <ol className="flex flex-wrap items-center gap-1">
            {v.steps.map((st, i) => (
              <li key={i} className="flex items-center gap-1">
                <Badge tone={st.ok ? (st.step === 'rolled_back' ? 'warn' : 'ok') : 'bad'}>{STEP_LABEL[st.step] ?? st.step}</Badge>
                {i < v.steps.length - 1 && <span className="text-[var(--text-secondary)]">→</span>}
              </li>
            ))}
          </ol>
          <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{v.policy_id} · {clock(v.steps[0]?.t ?? 0)}</div>
        </div>
      )}
      <div className="mt-4 flex items-center justify-between rounded-md border border-[var(--border-color)] px-3 py-2 text-[12px]">
        <div>
          <div className="font-medium">Watchdog</div>
          <div className="text-[11px] text-[var(--text-secondary)]">separate process · timeout {wd?.timeout_s ?? '—'} s · heartbeat age {fmt(wd?.heartbeat_age_s, 2, 's')}</div>
        </div>
        {!wdLive ? <Badge tone="bad">not running</Badge> : wd!.healthy ? <Badge tone="ok">controller alive</Badge> : <Badge tone="bad">heartbeat stale</Badge>}
      </div>
      <div className="mt-3 max-h-36 space-y-1 overflow-auto text-[11px]">
        {live.events.filter(e => e.type.startsWith('policy.') || e.type.startsWith('watchdog.') || e.type.startsWith('capacity.')).slice(0, 12).map(e => (
          <div key={e.id} className="flex gap-2"><span className="font-mono text-[var(--text-secondary)]">{clock(e.ts)}</span><span className="font-medium">{e.type}</span>
            <span className="truncate text-[var(--text-secondary)]">{String((e.detail as Record<string, unknown>).reason ?? (e.detail as Record<string, unknown>).trigger ?? '')}</span></div>
        ))}
      </div>
    </Card>
  );
}

function FlowTable({ act }: { act: Act }) {
  const { data: flows, error } = usePoll<Flow[]>('/api/flows', 1500);
  const rows = (flows ?? []).filter(f => !f.system).sort((a, b) => b.rate_down_mbps - a.rate_down_mbps);
  return (
    <Card title="Flows (header metadata only)" right={<span className="text-[11px] text-[var(--text-secondary)]">confidence below τ → Unknown → best effort</span>}>
      {error ? <Empty>{error}</Empty> : rows.length === 0 ? <Empty>No flows yet. Run a scenario to generate traffic. (Only the rules and pathqos arms classify.)</Empty> : (
        <div className="max-h-[360px] overflow-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="sticky top-0 bg-white text-[11px] text-[var(--text-secondary)]">
              <tr className="border-b border-[var(--border-color)]">
                <th className="py-1.5 pr-2 font-medium">Device</th><th className="pr-2 font-medium">Flow</th><th className="pr-2 font-medium">IP</th>
                <th className="pr-2 font-medium">Class</th><th className="pr-2 font-medium">Confidence</th><th className="pr-2 font-medium">Source</th>
                <th className="pr-2 text-right font-medium">Down</th><th className="pl-2 font-medium">Override</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(f => (
                <tr key={f.id} className="border-b border-[var(--surface-soft)]">
                  <td className="py-1.5 pr-2 font-medium">{f.device}</td>
                  <td className="pr-2 font-mono text-[11px]">{f.proto} :{f.home_port} ↔ {f.remote_port}</td>
                  <td className="pr-2">{f.family}</td>
                  <td className="pr-2"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: CLASS_COLORS[f.class] }} />{f.class}</span></td>
                  <td className="pr-2">{f.confidence == null ? <span className="text-[var(--text-secondary)]">n/a</span> : (
                    <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-14 overflow-hidden rounded bg-[var(--surface-soft)]"><span className="block h-full bg-[var(--cobalt)]" style={{ width: `${f.confidence * 100}%` }} /></span>{(f.confidence * 100).toFixed(0)}%</span>)}</td>
                  <td className="pr-2 text-[var(--text-secondary)]">{f.source}</td>
                  <td className="pr-2 text-right tabular-nums">{f.rate_down_mbps.toFixed(2)} Mbps</td>
                  <td className="pl-2">
                    <select className="rounded border border-[var(--border-color)] bg-white px-1 py-0.5 text-[11px]" value={f.override ?? ''}
                      onChange={e => e.target.value && act(() => api(`/api/flows/${f.id}/class`, { method: 'PUT', json: { class: e.target.value } }), `Flow pinned to ${e.target.value}`)}>
                      <option value="">—</option>{CLASSES.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AllocationPanel() {
  const live = useLiveCtx();
  const plan = live.state?.plan;
  const cls = plan?.classes?.dl;
  return (
    <Card title="Download class allocation (HTB)">
      {!cls ? <Empty>The {live.state?.arm ?? '—'} arm uses {plan?.mode ?? 'no'} shaping without per-class rates.</Empty> : (
        <div className="text-[12px]">
          <div className="flex h-6 overflow-hidden rounded">
            {Object.entries(cls).map(([k, c]) => (
              <div key={k} title={`${k}: ${c.rate_mbps} Mbps guaranteed`} style={{ width: `${(c.rate_mbps / plan!.rate_dl) * 100}%`, background: CLASS_COLORS[k] }} />
            ))}
          </div>
          <table className="mt-3 w-full">
            <tbody>
              {Object.entries(cls).map(([k, c]) => (
                <tr key={k} className="border-b border-[var(--surface-soft)]">
                  <td className="py-1"><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: CLASS_COLORS[k] }} />{k}</td>
                  <td className="text-right tabular-nums">{c.rate_mbps.toFixed(1)} Mbps</td>
                  <td className="text-right text-[var(--text-secondary)]">prio {c.prio}</td>
                  <td className="text-right text-[var(--text-secondary)]">ceil {c.ceil_mbps.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            Guaranteed rates sum to the shaper ({plan!.rate_dl} Mbps). Every class may borrow up to the ceiling. Bulk keeps its floor even when
            interactive traffic has priority. Active leases: {plan!.intents.length ? plan!.intents.join(', ') : 'none'}.
          </p>
        </div>
      )}
    </Card>
  );
}
