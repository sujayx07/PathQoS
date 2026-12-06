'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Check, ChevronRight, CircleSlash, Clock, Flag, Gauge, HeartPulse, Network, Play, Power, ShieldAlert, ShieldCheck, Skull, Square, Undo2, Zap } from 'lucide-react';
import { useLiveCtx } from '@/components/shell';
import { TimeChart } from '@/components/charts';
import { Count, useHashTab, ViewIntro, ViewSwitch } from '@/components/tabs';
import { Badge, Button, Card, CLASS_COLORS, Disclosure, Dot, Empty, Kpi, Offline, ProgressRing, Segmented, Skeleton, Stepper, Toast, type Tone } from '@/components/ui';
import { api, ApiError, clock, fmt, usePoll, type EventRow, type Flow, type Intent } from '@/lib/api';
import { ARM_INFO, ARMS, armName } from '@/lib/labels';
import { cn } from '@/lib/utils';

const DEVICES = ['laptop', 'tv-1', 'tv-2', 'tv-3', 'console', 'desktop'];
const GOALS = ['work-call', 'gaming', 'streaming'];
const CLASSES = ['call', 'gaming', 'streaming', 'bulk', 'unknown'];

type Msg = { tone: 'ok' | 'bad'; text: string };
type Act = (fn: () => Promise<unknown>, ok: string) => Promise<void>;

const delayTone = (v: number | null | undefined, good: number, warn: number): Tone | undefined =>
  v == null ? undefined : v < good ? 'good' : v < warn ? 'warn' : 'bad';

const TAB_IDS = ['overview', 'controls', 'leases', 'traffic'] as const;
type TabId = typeof TAB_IDS[number];

const useTab = () => useHashTab(TAB_IDS);

export default function Console() {
  const live = useLiveCtx();
  const [msg, setMsg] = useState<Msg | null>(null);
  const clear = useCallback(() => setMsg(null), []);
  const act: Act = async (fn, ok) => {
    try { await fn(); setMsg({ tone: 'ok', text: ok }); }
    catch (e) { setMsg({ tone: 'bad', text: e instanceof ApiError ? e.message : 'controller unreachable' }); }
  };

  const last = live.telemetry[live.telemetry.length - 1];
  const tEnd = last?.t ?? 0;
  const data = useMemo(() => live.telemetry.map(x => ({ ...x, x: x.t - tEnd })), [live.telemetry, tEnd]);
  const s = live.state;
  const load = s?.load_ratio ?? 0;
  const [tab, setTab] = useTab();
  const running = live.scenario?.status === 'running';
  const leases = s?.intents.filter(i => i.state === 'active').length ?? 0;

  const tabs: { value: TabId; label: React.ReactNode }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'controls', label: <>Run &amp; control{running && <Dot tone="info" pulse />}</> },
    { value: 'leases', label: <>Leases &amp; verification{leases > 0 && <Count n={leases} />}{s?.verifying && <Dot tone="info" pulse />}</> },
    { value: 'traffic', label: <>Traffic{live.flowCount > 0 && <Count n={live.flowCount} />}</> },
  ];

  return (
    <div className="space-y-4">
      <Offline error={live.connected ? null : 'WebSocket closed'} />
      {msg && <Toast tone={msg.tone} text={msg.text} onClose={clear} />}

      <ViewSwitch label="Console view" value={tab} onChange={setTab} options={tabs} />

      <div key={tab} className="page-in space-y-4">
      {tab === 'overview' && <>
      <Hero onMode={() => setTab('controls')} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile><Kpi size="sm" label="Line rate (emulated)" value={fmt(last?.true_dl_mbps, 0)} unit="Mbps" sub="tbf ground truth" /></Tile>
        <Tile><Kpi size="sm" label="Estimated capacity" value={fmt(last?.estimate_mbps, 1)} unit="Mbps" sub={s?.estimator?.state ?? 'not adaptive in this mode'} /></Tile>
        <Tile><Kpi size="sm" label="Modem queue" value={last?.isp_backlog_bytes == null ? '—' : (last.isp_backlog_bytes / 1000).toFixed(0)} unit="KB" sub="emulated ISP buffer" /></Tile>
        <Tile><Kpi size="sm" label="Controller CPU" value={fmt(s?.cpu_pct, 1)} unit="%" sub={`${live.flowCount} flows tracked`} /></Tile>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Capacity" subtitle="The emulated line, what the controller thinks it is, the shaper it set, and what was delivered."
          right={<Badge tone="muted">last 90 s</Badge>}>
          {data.length < 2 ? <ChartWait /> :
            <TimeChart data={data} unit="Mbps" series={[
              { key: 'dl_mbps', name: 'Delivered', color: '#34c759', width: 1.6, area: true },
              { key: 'true_dl_mbps', name: 'Line rate (emulated)', color: '#1d1d1f', width: 2.4 },
              { key: 'shaper_mbps', name: 'Shaper', color: '#0071e3', width: 2 },
              { key: 'estimate_mbps', name: 'Estimate', color: '#ff9f0a', dash: '5 4', width: 2 },
            ]} />}
        </Card>
        <Card title="Delay" subtitle="One-way delay of the interactive probe and of call packets. Above the red line a call starts to break up."
          right={<Badge tone="muted">shared host clock</Badge>}>
          {data.length < 2 ? <ChartWait /> :
            <TimeChart data={data} unit="ms" refLine={{ y: 100, label: 'call deadline 100 ms' }} band={{ from: 100, color: 'rgba(255,59,48,.06)' }} series={[
              { key: 'probe_ms', name: 'Probe median', color: '#0071e3', area: true },
              { key: 'call_p95_ms', name: 'Call p95', color: '#ff375f', width: 2.2 },
            ]} />}
        </Card>
      </div>

      <RecentActivity />
      </>}

      {tab === 'controls' && <>
        <ViewIntro title="Run and control the testbed" text="Pick a scenario to replay household traffic, choose how the router manages it, or change the line and inject faults." />
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <ScenarioPanel act={act} />
          <ModePanel act={act} />
          <LinkFaultPanel act={act} />
        </div>
      </>}

      {tab === 'leases' && <>
        <ViewIntro title="Leases and verification" text="Give one device priority for a while, and watch every resulting shaper change get checked before it is kept." />
        <div className="grid gap-4 xl:grid-cols-2">
          <IntentPanel act={act} />
          <VerifyPanel />
        </div>
      </>}

      {tab === 'traffic' && <>
        <ViewIntro title="Traffic" text="Every connection the router sees and how the bandwidth is split between classes. Header metadata only; payloads are never read." />
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="min-w-0 xl:col-span-2"><FlowTable act={act} /></div>
          <AllocationPanel load={load} />
        </div>
      </>}
      </div>
    </div>
  );
}

const NOISY = new Set(['flow.classified', 'policy.snapshot', 'policy.apply', 'policy.readback', 'policy.verify']);

function describe(e: EventRow): { text: string; icon: typeof Play; tone: Tone } {
  const d = e.detail as Record<string, unknown>;
  const arm = d.arm ? armName(String(d.arm)) : '';
  switch (e.type) {
    case 'controller.started': return { text: `Controller started in ${arm} mode`, icon: Power, tone: 'good' };
    case 'controller.stopped': return { text: `Controller stopped${arm ? ` (${arm})` : ''}`, icon: Power, tone: 'muted' };
    case 'experiment.started': return { text: `Scenario ${d.scenario ?? ''} started under ${arm}`, icon: Play, tone: 'info' };
    case 'experiment.completed': return { text: `Scenario ${d.scenario ?? ''} finished under ${arm}`, icon: Flag, tone: 'good' };
    case 'policy.committed': return { text: `Shaper change verified and kept${d.reason ? `: ${d.reason}` : ''}`, icon: ShieldCheck, tone: 'good' };
    case 'policy.rolled_back': return { text: `Shaper change rolled back${d.reason ? `: ${d.reason}` : ''}`, icon: Undo2, tone: 'warn' };
    case 'policy.rejected': return { text: `Safety shield rejected a change${d.reason ? `: ${d.reason}` : ''}`, icon: ShieldAlert, tone: 'bad' };
    case 'watchdog.triggered': return { text: 'Watchdog noticed the controller stopped responding', icon: HeartPulse, tone: 'bad' };
    case 'watchdog.restored': return { text: 'Watchdog restored a safe shaper plan', icon: HeartPulse, tone: 'warn' };
    case 'watchdog.restarted_controller': return { text: 'Watchdog restarted the controller', icon: HeartPulse, tone: 'good' };
    case 'watchdog.started': return { text: 'Watchdog started', icon: HeartPulse, tone: 'muted' };
    case 'link.changed': return { text: `Emulated line set to ${d.dl_mbps ?? '?'} Mbps`, icon: Zap, tone: 'info' };
    case 'testbed.built': return { text: 'Testbed network built', icon: Network, tone: 'muted' };
  }
  if (e.type.startsWith('capacity.')) return { text: `Capacity estimate ${e.type.split('.')[1]}${d.estimate_mbps ? ` to ${Number(d.estimate_mbps).toFixed(1)} Mbps` : ''}`, icon: Gauge, tone: 'info' };
  if (e.type.startsWith('intent.')) return { text: `Lease ${e.type.split('.')[1]}${d.goal ? `: ${d.goal}` : ''}${d.device ? ` on ${d.device}` : ''}`, icon: Clock, tone: 'info' };
  if (e.type.startsWith('fault')) return { text: `Fault injected: ${e.type.split('.').slice(1).join(' ')}`, icon: Skull, tone: 'bad' };
  return { text: e.type, icon: Activity, tone: 'muted' };
}

function ago(ts: number, now: number) {
  const s = Math.max(0, Math.round(now - ts));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return clock(ts);
}

const TONE_BG: Record<Tone, string> = { good: 'bg-good-dot', warn: 'bg-warn-dot', bad: 'bg-bad-dot', info: 'bg-accent', muted: 'bg-ink3' };

function RecentActivity() {
  const live = useLiveCtx();
  const now = useNow(5000);
  const items = live.events.filter(e => !NOISY.has(e.type)).slice(0, 8);
  return (
    <Card title="Recent activity" subtitle="What the controller has been doing, newest first."
      right={<Link href="/events" className="press inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[14px] font-medium text-accent hover:bg-accent-soft">Open event log<ChevronRight size={15} /></Link>}>
      {!items.length ? <Empty compact>No events yet. They appear here as soon as the controller does something.</Empty> : (
        <ol className="relative">
          {items.map((e, i) => {
            const d = describe(e);
            return (
              <li key={e.id} className="page-in relative flex gap-4 pb-4 last:pb-0">
                {i < items.length - 1 && <span aria-hidden className="absolute bottom-0 left-[17px] top-9 w-[2px] rounded-full bg-[rgba(60,60,67,.1)]" />}
                <span className={cn('relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-[0_4px_10px_-4px_rgba(0,0,0,.35)]', TONE_BG[d.tone])}>
                  <d.icon size={16} strokeWidth={2.2} />
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <div className="truncate text-[15px] font-medium text-ink" title={d.text}>{d.text}</div>
                  <div className="text-[13px] text-ink3"><span className="capitalize">{e.component}</span> · {ago(e.ts, now)} · <span className="font-mono">{e.type}</span></div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

function Tile({ children }: { children: React.ReactNode }) {
  return <div className="glass lift min-w-0 rounded-[20px] px-4 py-4 sm:px-5">{children}</div>;
}

function ChartWait() {
  return (
    <div className="space-y-3">
      <div className="flex gap-2"><Skeleton className="h-6 w-24" /><Skeleton className="h-6 w-20" /><Skeleton className="h-6 w-16" /></div>
      <Skeleton className="h-[230px] w-full" />
    </div>
  );
}

function Hero({ onMode }: { onMode: () => void }) {
  const live = useLiveCtx();
  const last = live.telemetry[live.telemetry.length - 1];
  const s = live.state;
  const probe = last?.probe_ms;
  const tone = delayTone(probe, 30, 100);
  const verdict = probe == null
    ? { word: 'Waiting for data', line: 'The probe reports as soon as the controller is running.' }
    : tone === 'good' ? { word: 'Responsive', line: `Interactive delay is ${probe.toFixed(1)} ms. Calls and games feel instant.` }
      : tone === 'warn' ? { word: 'Strained', line: `Delay has risen to ${probe.toFixed(1)} ms. Calls may start to stutter.` }
        : { word: 'Congested', line: `Delay is ${probe.toFixed(1)} ms, past the 100 ms call deadline.` };
  const load = Math.min(1, s?.load_ratio ?? 0);
  const arm = s?.arm ? ARM_INFO[s.arm] : null;
  return (
    <section className="glass overflow-hidden rounded-[26px]">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <div className="relative flex min-w-0 flex-col justify-between gap-6 p-5 sm:p-7">
          <div className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full opacity-60 blur-3xl transition-colors duration-1000"
            style={{ background: tone === 'bad' ? '#ff3b30' : tone === 'warn' ? '#ff9f0a' : tone === 'good' ? '#34c759' : '#aeaeb2' }} aria-hidden />
          <div className="relative">
            <div className="flex items-center gap-2 text-[14px] font-medium text-ink2"><Dot tone={tone ?? 'muted'} pulse={live.connected} />Right now</div>
            <div className={cn('display mt-2 text-[40px] font-bold leading-[1.05] sm:text-[46px]',
              tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink')}>{verdict.word}</div>
            <p className="mt-2 max-w-[34ch] text-[16px] leading-snug text-ink2">{verdict.line}</p>
          </div>
          <button type="button" onClick={onMode} title="Change mode" className="press relative flex items-center gap-3 rounded-[16px] bg-white/60 p-3 pr-4 text-left hover:bg-white/80">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: arm?.color ?? '#8e8e93' }}><Gauge size={17} /></span>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-ink">{arm ? `${arm.name} mode` : 'No mode yet'}</span>
              <span className="block truncate text-[13px] text-ink2">{arm?.short ?? 'Waiting for the controller.'}</span>
            </span>
            <ChevronRight size={16} className="ml-auto shrink-0 text-ink3" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-px bg-[rgba(60,60,67,.08)] lg:border-l lg:border-white/60">
          <HeroCell><Kpi size="lg" label="Interactive delay" value={fmt(probe, 1)} unit="ms" sub="probe, one-way" tone={tone} /></HeroCell>
          <HeroCell><Kpi size="lg" label="Call p95 (1 s)" value={fmt(last?.call_p95_ms, 1)} unit="ms" sub="during a scenario" tone={delayTone(last?.call_p95_ms, 50, 100)} /></HeroCell>
          <HeroCell>
            <Kpi size="lg" label="Download throughput" value={fmt(last?.dl_mbps, 1)} unit="Mbps" sub={`load ${fmt(load * 100, 0, '%')} of shaper`}>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-fill">
                <div className="h-full rounded-full bg-good-dot transition-[width] duration-700" style={{ width: `${load * 100}%` }} />
              </div>
            </Kpi>
          </HeroCell>
          <HeroCell><Kpi size="lg" label="Shaper rate" value={fmt(last?.shaper_mbps, 1)} unit="Mbps" sub={s?.plan?.mode ? `${s.plan.mode} at the router` : '—'} /></HeroCell>
        </div>
      </div>
    </section>
  );
}

function HeroCell({ children }: { children: React.ReactNode }) {
  return <div className="min-w-0 bg-white/45 p-4 sm:p-6">{children}</div>;
}

function ScenarioPanel({ act }: { act: Act }) {
  const live = useLiveCtx();
  const { data: scenarios } = usePoll<{ name: string; title: string; duration_s: number }[]>('/api/scenarios', 0);
  const [name, setName] = useState('s2_wan_drop');
  const sc = live.scenario;
  const running = sc?.status === 'running';
  const progress = sc?.progress ?? 0;
  return (
    <Card title="Run a scenario" subtitle="Plays scripted household traffic through the testbed and scores it.">
      <div className="space-y-4">
        <div className="space-y-2">
          {(scenarios ?? []).map(x => (
            <label key={x.name} className={cn('press flex cursor-pointer items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 text-[14px]',
              name === x.name ? 'bg-white shadow-[0_4px_14px_-8px_rgba(0,0,0,.25),0_0_0_0.5px_rgba(0,0,0,.05)]' : 'bg-fill2 hover:bg-fill',
              running && 'pointer-events-none opacity-60')}>
              <input type="radio" name="scenario" className="sr-only" checked={name === x.name} onChange={() => setName(x.name)} disabled={running} />
              <span className="min-w-0">
                <span className="block font-medium text-ink">{x.title}</span>
                <span className="text-[13px] text-ink3">{x.duration_s} s</span>
              </span>
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors', name === x.name ? 'bg-accent text-white' : 'border border-[rgba(60,60,67,.2)]')}>
                {name === x.name && <Check size={12} strokeWidth={3} />}
              </span>
            </label>
          ))}
          {!scenarios && <><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></>}
        </div>

        {sc && sc.status !== 'idle' ? (
          <div className="flex items-center gap-4 rounded-[16px] bg-white/60 p-3.5">
            <ProgressRing value={sc.status === 'finished' ? 1 : progress} color={sc.status === 'finished' ? '#34c759' : '#0071e3'}>
              <span className="num text-[14px] font-semibold">{Math.round((sc.status === 'finished' ? 1 : progress) * 100)}%</span>
            </ProgressRing>
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="truncate text-[14px] font-semibold text-ink">{sc.title}</div>
              <div className="text-ink2">{armName(sc.arm)} · seed {sc.seed}</div>
              <div className="mt-0.5 capitalize text-ink3">{sc.status}{sc.elapsed_s ? ` · ${sc.elapsed_s.toFixed(0)} s` : ''}</div>
            </div>
            {running
              ? <Button tone="danger" onClick={() => act(() => api('/api/scenarios/stop', { method: 'POST' }), 'Scenario stopped')}><Square size={13} fill="currentColor" />Stop</Button>
              : <Button tone="primary" onClick={() => act(() => api('/api/scenarios/run', { method: 'POST', json: { name, seed: 1 } }), `Started ${name}`)}><Play size={13} fill="currentColor" />Run again</Button>}
          </div>
        ) : (
          <Button tone="primary" size="lg" className="w-full" onClick={() => act(() => api('/api/scenarios/run', { method: 'POST', json: { name, seed: 1 } }), `Started ${name}`)}>
            <Play size={15} fill="currentColor" />Run scenario
          </Button>
        )}
        {sc?.status === 'finished' && sc.metrics && <ScenarioResult m={sc.metrics} />}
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
    <div className="page-in">
      <div className="mb-2 text-[13px] font-semibold text-ink2">Result of the last run</div>
      <div className="grid grid-cols-2 gap-2">
        {shown.map(([k, l]) => (
          <div key={k} className="rounded-[12px] bg-white/60 px-3 py-2">
            <div className="text-[12px] text-ink3">{l}</div>
            <div className="num text-[20px] font-semibold text-ink">{m[k] == null ? <span className="text-[14px] text-warn">did not recover</span> : Number(m[k]).toFixed(2)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ModePanel({ act }: { act: Act }) {
  const live = useLiveCtx();
  const running = live.scenario?.status === 'running';
  const current = live.state?.arm;
  return (
    <Card title="Control mode" subtitle="Switching restarts the controller. Modes are listed from simplest to the full system.">
      <div role="radiogroup" aria-label="Control mode" className="overflow-hidden rounded-[16px] bg-white/55">
        {ARMS.map((a, i) => {
          const on = current === a;
          return (
            <button key={a} type="button" role="radio" aria-checked={on} disabled={running}
              onClick={() => !on && act(() => api('/api/arm', { method: 'POST', json: { arm: a } }), `Switched to ${ARM_INFO[a].name}`)}
              className={cn('press flex w-full items-center gap-3 px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-50',
                i > 0 && 'border-t border-hair', on ? 'bg-white' : 'hover:bg-white/70')}>
              <span className="h-7 w-1.5 shrink-0 rounded-full" style={{ background: ARM_INFO[a].color, opacity: on ? 1 : 0.35 }} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-ink">{ARM_INFO[a].name} <span className="font-mono text-[12px] font-normal text-ink3">{a}</span></span>
                <span className="block text-[13px] leading-snug text-ink2">{ARM_INFO[a].short}</span>
              </span>
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-accent transition-opacity', on ? 'opacity-100' : 'opacity-0')}>
                <Check size={18} strokeWidth={2.6} />
              </span>
            </button>
          );
        })}
      </div>
      {running && <p className="mt-3 text-[13px] text-ink3">Locked while a scenario runs.</p>}
    </Card>
  );
}

function LinkFaultPanel({ act }: { act: Act }) {
  const live = useLiveCtx();
  const line = live.state?.bottleneck.dl_mbps ?? null;
  const faults = [
    { path: '/api/faults/invalid-rate', icon: ShieldAlert, label: 'Invalid rate', what: 'Out-of-bounds rate. The safety shield should reject it.', ok: 'Injected out-of-bounds rate: expect rejection' },
    { path: '/api/faults/bad-rate', icon: ShieldAlert, label: 'Bad rate', what: 'A harmful shaper rate. Verification should roll it back under load.', ok: 'Injected bad shaper rate: expect rollback if there is load' },
    { path: '/api/faults/kill-controller', icon: Skull, label: 'Kill controller', what: 'Stops the controller. The watchdog should restore a safe state.', ok: 'Controller killed: watchdog should restore and restart it' },
  ];
  return (
    <Card title="Line and faults" subtitle="Change the emulated ISP line or break things on purpose to see recovery.">
      <div className="space-y-5">
        <div>
          <div className="mb-2 flex items-center justify-between text-[14px]">
            <span className="font-medium text-ink">Emulated line rate</span>
            <span className="num text-ink3">now {fmt(line, 0, 'Mbps')}</span>
          </div>
          <Segmented stretch ariaLabel="Emulated line rate" value={line}
            options={[100, 50, 20, 10].map(r => ({ value: r, label: <>{r}<span className="hidden text-[12px] text-ink3 sm:inline">Mbps</span></> }))}
            onChange={r => act(() => api('/api/link', { method: 'POST', json: { dl_mbps: r } }), `Line set to ${r} Mbps (emulated)`)} />
        </div>
        <div>
          <div className="mb-2 text-[14px] font-medium text-ink">Fault injection</div>
          <div className="space-y-2">
            {faults.map(f => (
              <div key={f.path} className="flex items-center gap-3 rounded-[14px] bg-white/55 px-3.5 py-2.5">
                <f.icon size={16} className="shrink-0 text-bad" />
                <div className="min-w-0 flex-1 text-[13px] leading-snug text-ink2"><span className="block text-[14px] font-medium text-ink">{f.label}</span>{f.what}</div>
                <Button size="sm" tone="danger" onClick={() => act(() => api(f.path, { method: 'POST' }), f.ok)}>Inject</Button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => { const id = setInterval(() => setNow(Date.now() / 1000), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

const LIFECYCLE = ['Requested', 'Validated', 'Active', 'Expired / Revoked'];

function IntentPanel({ act }: { act: Act }) {
  const live = useLiveCtx();
  const now = useNow();
  const [device, setDevice] = useState('laptop');
  const [goal, setGoal] = useState('work-call');
  const [ttl, setTtl] = useState(1);
  const intents: Intent[] = live.state?.intents ?? [];
  const classifying = live.state?.arm === 'rules' || live.state?.arm === 'pathqos';
  return (
    <Card title="Intent leases" subtitle="Ask the network to prioritise one device for a goal, for a limited time.">
      {!classifying && (
        <div className="mb-4 flex items-center gap-2.5 rounded-[14px] bg-warn-soft px-3.5 py-2.5 text-[14px] text-warn">
          <CircleSlash size={15} className="shrink-0" />{armName(live.state?.arm)} mode has no leases. Switch to Rules or PathQoS.
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
        <label className="text-[13px] font-medium text-ink2">Device
          <select className="field mt-1 block w-full sm:w-36" value={device} onChange={e => setDevice(e.target.value)}>{DEVICES.map(d => <option key={d}>{d}</option>)}</select>
        </label>
        <div className="text-[13px] font-medium text-ink2">Goal
          <Segmented className="mt-1" stretch ariaLabel="Goal" value={goal} onChange={setGoal} options={GOALS.map(g => ({ value: g, label: g }))} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div className="text-[13px] font-medium text-ink2">Lease length (TTL, min)
          <Segmented className="mt-1" ariaLabel="TTL in minutes" value={ttl} onChange={setTtl} options={[1, 5, 15, 45, 120].map(m => ({ value: m, label: String(m) }))} />
        </div>
        <Button tone="primary" disabled={!classifying}
          onClick={() => act(() => api<Intent>('/api/intents', { method: 'POST', json: { device, goal, ttl_min: ttl } }).then(i => {
            if (i.state === 'rejected') throw new ApiError(409, `Rejected: ${i.reason}`);
          }), `Lease requested: ${goal} for ${device}, ${ttl} min`)}>Request lease</Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1 text-[12px] text-ink3">
        {LIFECYCLE.map((l, i) => <span key={l} className="flex items-center gap-1">{l}{i < LIFECYCLE.length - 1 && <span aria-hidden>›</span>}</span>)}
      </div>
      <div className="mt-2 space-y-2">
        {intents.length === 0 && <Empty compact>No leases yet.</Empty>}
        {intents.slice(0, 6).map(i => {
          const left = Math.max(0, i.expires - now);
          const total = Math.max(1, i.ttl_min * 60);
          const tone: Tone = i.state === 'active' ? 'good' : i.state === 'rejected' ? 'bad' : i.decision === 'downgraded' ? 'warn' : 'muted';
          return (
            <div key={i.id} className="page-in flex items-center gap-3 rounded-[14px] bg-white/60 px-3.5 py-2.5 text-[14px]">
              {i.state === 'active'
                ? <ProgressRing value={left / total} size={36} stroke={4} color="#34c759"><span className="num text-[9px] font-semibold">{Math.ceil(left / 60)}m</span></ProgressRing>
                : <span className="flex h-9 w-9 shrink-0 items-center justify-center"><Dot tone={tone} /></span>}
              <div className="min-w-0 flex-1">
                <div className="font-medium text-ink">{i.goal} <span className="text-ink3">on</span> {i.device} <span className="font-mono text-[12px] text-ink3">{i.id}</span></div>
                <div className="truncate text-[13px] text-ink2" title={i.reason}>{i.reason}</div>
              </div>
              {i.state === 'active' && <span className="num font-mono text-[14px] text-ink">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(Math.floor(left % 60)).padStart(2, '0')}</span>}
              <Badge tone={tone}>{i.state}{i.decision === 'downgraded' ? ' (downgraded)' : ''}</Badge>
              {i.state === 'active' && <Button size="sm" onClick={() => act(() => api(`/api/intents/${i.id}`, { method: 'DELETE' }), `Revoked ${i.id}`)}>Revoke</Button>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function VerifyPanel() {
  const live = useLiveCtx();
  const { data: hist } = usePoll<{ policy_id: string; reason: string; outcome: string; steps: { step: string; ok: boolean; t: number }[] }[]>('/api/policies/history', 1500);
  const { data: sys } = usePoll<{ watchdog: { healthy: boolean; heartbeat_age_s: number | null; timeout_s: number; age_s: number; last_restore: unknown } | null }>('/api/system/info', 2000);
  const v = hist?.[0];
  const wd = sys?.watchdog;
  const wdLive = wd && wd.age_s < 3;
  const recent = live.events.filter(e => e.type.startsWith('policy.') || e.type.startsWith('watchdog.') || e.type.startsWith('capacity.')).slice(0, 12);
  return (
    <Card title="Verification and recovery" subtitle="Every shaper change is applied, read back from the kernel and checked before it is kept.">
      <div className="flex items-center gap-3 rounded-[16px] bg-white/60 px-4 py-3">
        <Dot tone={!wdLive ? 'bad' : wd!.healthy ? 'good' : 'bad'} pulse={!!wdLive && wd!.healthy} />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-ink">Watchdog</div>
          <div className="text-[13px] text-ink2">Separate process · timeout {wd?.timeout_s ?? '—'} s · heartbeat age {fmt(wd?.heartbeat_age_s, 2, 's')}</div>
        </div>
        {!wdLive ? <Badge tone="bad">not running</Badge> : wd!.healthy ? <Badge tone="good">controller alive</Badge> : <Badge tone="bad">heartbeat stale</Badge>}
      </div>

      <div className="mt-4">
        {!v ? <Empty compact>No policy change verified yet. Request a lease or inject a fault to see one.</Empty> : (
          <div className="page-in">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-[15px] font-semibold text-ink" title={v.reason}>{v.reason}</div>
                <div className="font-mono text-[12px] text-ink3">{v.policy_id} · {clock(v.steps[0]?.t ?? 0)}</div>
              </div>
              <Badge tone={v.outcome === 'committed' ? 'good' : v.outcome === 'rolled_back' ? 'warn' : v.outcome === 'rejected' ? 'bad' : 'info'}>{v.outcome ?? 'verifying'}</Badge>
            </div>
            <Stepper steps={v.steps} />
          </div>
        )}
      </div>

      {recent.length > 0 && (
        <Disclosure className="mt-4" summary={`Recent policy, capacity and watchdog events (${recent.length})`}>
          <div className="scroll-thin max-h-44 space-y-1 overflow-auto text-[13px]">
            {recent.map(e => (
              <div key={e.id} className="flex gap-3 rounded-lg px-2 py-1 hover:bg-white/60">
                <span className="num shrink-0 font-mono text-ink3">{clock(e.ts)}</span>
                <span className="shrink-0 font-medium text-ink">{e.type}</span>
                <span className="truncate text-ink2">{String((e.detail as Record<string, unknown>).reason ?? (e.detail as Record<string, unknown>).trigger ?? '')}</span>
              </div>
            ))}
          </div>
        </Disclosure>
      )}
    </Card>
  );
}

function FlowTable({ act }: { act: Act }) {
  const { data: flows, error } = usePoll<Flow[]>('/api/flows', 1500);
  const rows = (flows ?? []).filter(f => !f.system).sort((a, b) => b.rate_down_mbps - a.rate_down_mbps);
  return (
    <Card title="Flows" subtitle="Each connection, its traffic class and how sure the classifier is. Below the confidence threshold τ a flow is Unknown and gets best effort."
      right={rows.length > 0 && <Badge tone="info">{rows.length} active</Badge>}>
      {error ? <Empty compact>{error}</Empty> : rows.length === 0 ? (
        <Empty>No flows yet. Run a scenario to generate traffic.<br /><span className="text-ink3">Only the Rules and PathQoS modes classify.</span></Empty>
      ) : (
        <div className="scroll-thin -mx-2 max-h-[380px] overflow-auto px-2">
          <table className="w-full text-left text-[14px]">
            <thead className="sticky top-0 z-[1] text-[12px] text-ink3 backdrop-blur">
              <tr>
                <th className="py-2 pr-3 font-medium">Device</th><th className="pr-3 font-medium">Flow</th><th className="pr-3 font-medium">IP</th>
                <th className="pr-3 font-medium">Class</th><th className="pr-3 font-medium">Confidence</th><th className="pr-3 font-medium">Source</th>
                <th className="pr-3 text-right font-medium">Down</th><th className="font-medium">Override</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(f => (
                <tr key={f.id} className="border-t border-hair transition-colors hover:bg-white/50">
                  <td className="py-2.5 pr-3 font-medium text-ink">{f.device}</td>
                  <td className="pr-3 font-mono text-[12px] text-ink2">{f.proto} :{f.home_port} ↔ {f.remote_port}</td>
                  <td className="pr-3 text-ink2">{f.family}</td>
                  <td className="pr-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[13px] font-medium"
                      style={{ background: `${CLASS_COLORS[f.class] ?? '#aeaeb2'}1f`, color: CLASS_COLORS[f.class] ?? '#6e6e73' }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: CLASS_COLORS[f.class] }} />{f.class}
                    </span>
                  </td>
                  <td className="pr-3">{f.confidence == null ? <span className="text-ink3">n/a</span> : (
                    <span className="inline-flex items-center gap-2">
                      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-fill"><span className="block h-full rounded-full bg-accent" style={{ width: `${f.confidence * 100}%` }} /></span>
                      <span className="num text-[13px] text-ink2">{(f.confidence * 100).toFixed(0)}%</span>
                    </span>)}</td>
                  <td className="pr-3 text-ink2">{f.source}</td>
                  <td className="num pr-3 text-right font-medium text-ink">{f.rate_down_mbps.toFixed(2)} <span className="text-ink3">Mbps</span></td>
                  <td>
                    <select className="field !py-1 !pl-2 text-[13px]" value={f.override ?? ''} aria-label={`Override class for ${f.device}`}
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

function AllocationPanel({ load }: { load: number }) {
  const live = useLiveCtx();
  const plan = live.state?.plan;
  const cls = plan?.classes?.dl;
  return (
    <Card title="Download allocation" subtitle="Guaranteed rate per traffic class (HTB).">
      {!cls ? <Empty compact>{armName(live.state?.arm)} mode uses {plan?.mode ?? 'no'} shaping without per-class rates.</Empty> : (
        <div>
          <div className="flex h-9 gap-[3px] overflow-hidden rounded-[12px]">
            {Object.entries(cls).map(([k, c]) => (
              <div key={k} title={`${k}: ${c.rate_mbps} Mbps guaranteed`} className="transition-[width] duration-700 first:rounded-l-[12px] last:rounded-r-[12px] hover:brightness-110"
                style={{ width: `${(c.rate_mbps / plan!.rate_dl) * 100}%`, background: CLASS_COLORS[k] }} />
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[12px] text-ink3"><span>0</span><span className="num">{plan!.rate_dl} Mbps shaper · load {(load * 100).toFixed(0)}%</span></div>
          <div className="mt-3">
            {Object.entries(cls).map(([k, c]) => (
              <div key={k} className="flex items-center gap-3 border-b border-hair py-2 text-[14px] last:border-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: CLASS_COLORS[k] }} />
                <span className="flex-1 font-medium capitalize text-ink">{k}</span>
                <span className="num font-semibold text-ink">{c.rate_mbps.toFixed(1)} <span className="font-normal text-ink3">Mbps</span></span>
                <span className="num w-14 text-right text-[13px] text-ink3">prio {c.prio}</span>
                <span className="num w-16 text-right text-[13px] text-ink3">ceil {c.ceil_mbps.toFixed(0)}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-ink2">
            Guaranteed rates add up to the shaper ({plan!.rate_dl} Mbps). Any class can borrow up to its ceiling. Bulk keeps its floor even when
            interactive traffic has priority. Active leases: {plan!.intents.length ? plan!.intents.join(', ') : 'none'}.
          </p>
        </div>
      )}
    </Card>
  );
}
