'use client';

import { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Cpu, Database, HeartPulse, PackageCheck, X } from 'lucide-react';
import { Badge, Button, Card, Dot, Offline, Row, Skeleton, type Tone } from '@/components/ui';
import { TestbedView, type Topo } from '@/components/testbed';
import { Count, useHashTab, ViewIntro, ViewSwitch } from '@/components/tabs';
import { api, ApiError, fmt, usePoll } from '@/lib/api';
import { armName, SETTING_INFO } from '@/lib/labels';
import { cn } from '@/lib/utils';

type Info = {
  dependencies: { ok: boolean; items: { name: string; kind: string; status: string; package?: string }[]; system: Record<string, string | boolean> };
  watchdog: { healthy: boolean; heartbeat_age_s: number | null; timeout_s: number; age_s: number; pid: number } | null;
  database: { ok: boolean; path: string };
  controller: { running: boolean; arm: string | null; cpu_pct: number | null };
  api: { host: string; port: number; auth: boolean };
};

const GROUPS: [string, string, string[]][] = [
  ['Emulated link', 'The pretend ISP line the testbed creates.', ['link_dl_mbps', 'link_ul_mbps', 'modem_buffer_bytes', 'base_delay_ms']],
  ['Shaper bounds', 'Limits the controller can never go outside.', ['min_rate_mbps', 'max_rate_mbps', 'shape_pct', 'static_rate_mbps', 'ul_shape_mbps', 'safe_rate_mbps']],
  ['Capacity estimator', 'How quickly the rate follows changes on the line.', ['probe_interval_ms', 'delay_thresh_ms', 'confirm_samples', 'dec_factor', 'inc_factor', 'inc_interval_ms', 'load_for_increase', 'cooldown_ms', 'hold_after_decrease_ms']],
  ['Classification', 'When a flow is confident enough to get a class.', ['tau', 'classify_window_s', 'onset_mbps']],
  ['Intents and fairness', 'How much leases may reserve, and what bulk always keeps.', ['max_reserved_pct', 'bulk_floor_pct', 'max_ttl_min', 'max_leases', 'call_reserve_mbps', 'gaming_reserve_mbps']],
  ['Verification and safety', 'Checking windows and watchdog timing.', ['verify_window_s', 'noise_band_ms', 'watchdog_timeout_s', 'heartbeat_interval_s']],
];

const TAB_IDS = ['health', 'testbed', 'settings'] as const;

export default function SystemPage() {
  const info = usePoll<Info>('/api/system/info', 3000);
  const topo = usePoll<Topo>('/api/topology', 5000);
  const settings = usePoll<Record<string, number | string>>('/api/settings', 0);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [note, setNote] = useState<{ tone: Tone; text: string } | null>(null);
  const [tab, setTab] = useHashTab(TAB_IDS);

  const changedKeys = Object.keys(edits).filter(k => settings.data && String(settings.data[k]) !== edits[k]);

  const save = async () => {
    const changed: Record<string, number> = {};
    for (const [k, v] of Object.entries(edits)) if (settings.data && String(settings.data[k]) !== v) changed[k] = Number(v);
    if (!Object.keys(changed).length) { setNote({ tone: 'muted', text: 'Nothing changed.' }); return; }
    try { await api('/api/settings', { method: 'PUT', json: changed }); setNote({ tone: 'good', text: `Saved: ${Object.keys(changed).join(', ')}` }); setEdits({}); settings.reload(); }
    catch (e) { setNote({ tone: 'bad', text: e instanceof ApiError ? `Rejected by backend validation: ${e.message}` : 'controller unreachable' }); }
  };

  const d = info.data;
  const wdRunning = !!d?.watchdog && d.watchdog.age_s <= 3;
  const checks = d ? [d.dependencies.ok, d.controller.running, wdRunning && d.watchdog!.healthy, d.database.ok] : [];
  const problems = checks.filter(ok => !ok).length;

  return (
    <div className="space-y-4">
      <Offline error={info.error} />

      <ViewSwitch label="System view" value={tab} onChange={setTab} options={[
        { value: 'health', label: <>Health{problems > 0 && <Count n={problems} tone="bad" />}</> },
        { value: 'testbed', label: 'Testbed' },
        { value: 'settings', label: <>Settings{changedKeys.length > 0 && <Count n={changedKeys.length} />}</> },
      ]} />

      <div key={tab} className="page-in space-y-4">
        {tab === 'health' && <HealthView d={d} problems={problems} wdRunning={wdRunning} />}
        {tab === 'testbed' && <TestbedView topo={topo.data} />}
        {tab === 'settings' && (
          <>
            <ViewIntro title="Settings" text="Tune the testbed and the controller. Every value is checked by the backend before it is saved." />
            {!settings.data ? <Skeleton className="h-96 rounded-[22px]" /> : (
              <div className="gap-4 md:columns-2 xl:columns-3">
                {GROUPS.map(([g, blurb, keys]) => (
                  <section key={g} className="glass mb-4 min-w-0 break-inside-avoid rounded-[22px] p-5">
                    <h3 className="display text-[17px] font-semibold text-ink">{g}</h3>
                    <p className="mb-3 text-[13px] text-ink3">{blurb}</p>
                    {keys.map(k => {
                      const v = edits[k] ?? (settings.data?.[k] !== undefined ? String(settings.data[k]) : '');
                      const dirty = changedKeys.includes(k);
                      const si = SETTING_INFO[k];
                      return (
                        <label key={k} className="flex items-center justify-between gap-3 border-t border-hair py-2.5 first-of-type:border-0">
                          <span className="min-w-0">
                            <span className="block truncate text-[14px] text-ink">{si?.label ?? k}</span>
                            <span className="block truncate font-mono text-[11.5px] text-ink3">{k}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <input className={cn('field num w-[104px] !py-1.5 text-right', dirty && '!border-accent !bg-accent-soft')} value={v}
                              onChange={e => setEdits({ ...edits, [k]: e.target.value })} />
                            <span className="w-10 text-[12px] text-ink3">{si?.unit ?? ''}</span>
                          </span>
                        </label>
                      );
                    })}
                  </section>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3 px-1">
              {note && <span className={cn('text-[14px]', note.tone === 'good' ? 'text-good' : note.tone === 'bad' ? 'text-bad' : 'text-ink2')}>{note.text}</span>}
              <Button tone="primary" onClick={save}>Save changes</Button>
            </div>
          </>
        )}
      </div>

      {changedKeys.length > 0 && (
        <div className="glass-dark toast-in fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full py-2 pl-5 pr-2 text-[14px] text-white">
          <span><b className="num">{changedKeys.length}</b> unsaved {changedKeys.length === 1 ? 'change' : 'changes'}</span>
          <button type="button" onClick={() => { setEdits({}); setNote(null); }} className="press rounded-full px-3 py-1.5 text-white/70 hover:bg-white/10 hover:text-white">Discard</button>
          <Button tone="primary" size="sm" onClick={save}>Save changes</Button>
        </div>
      )}
    </div>
  );
}

function HealthView({ d, problems, wdRunning }: { d: Info | null; problems: number; wdRunning: boolean }) {
  const deps = d?.dependencies.items ?? [];
  const depsOk = deps.filter(i => i.status === 'available' || i.status === 'loaded').length;
  const kinds = [...new Set(deps.map(i => i.kind))];
  return (
    <>
      <section className="glass overflow-hidden rounded-[26px]">
        <div className="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,2fr)]">
          <div className="relative flex items-center gap-4 p-6 sm:p-7">
            <div className="pointer-events-none absolute -left-16 -top-20 h-60 w-60 rounded-full opacity-50 blur-3xl"
              style={{ background: !d ? '#aeaeb2' : problems ? '#ff3b30' : '#34c759' }} aria-hidden />
            <span className={cn('relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-white shadow-[0_10px_24px_-10px_rgba(0,0,0,.4)]',
              !d ? 'bg-ink3' : problems ? 'bg-bad-dot' : 'bg-good-dot')}>
              {problems ? <AlertTriangle size={26} /> : <CheckCircle2 size={28} />}
            </span>
            <div className="relative min-w-0">
              <div className="display text-[30px] font-bold leading-tight text-ink">
                {!d ? 'Checking…' : problems ? `${problems} ${problems === 1 ? 'problem' : 'problems'}` : 'All systems go'}
              </div>
              <p className="text-[15px] text-ink2">{!d ? 'Asking the controller for its status.' : problems ? 'Fix the items marked in red below.' : 'Everything the testbed needs is present and running.'}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-px bg-[rgba(60,60,67,.08)] xl:grid-cols-4 lg:border-l lg:border-white/60">
            <Status icon={PackageCheck} label="Dependencies" ok={d?.dependencies.ok} value={d ? `${depsOk} / ${deps.length}` : '—'}
              sub={d ? (d.dependencies.ok ? 'all present' : 'missing dependencies') : 'checking'} />
            <Status icon={Cpu} label="Controller" ok={d?.controller.running} value={d ? (d.controller.running ? 'Running' : 'Stopped') : '—'}
              sub={d ? `${armName(d.controller.arm)} · CPU ${fmt(d.controller.cpu_pct, 1, '%')}` : 'checking'} />
            <Status icon={HeartPulse} label="Watchdog" ok={d ? wdRunning && d.watchdog!.healthy : undefined}
              value={!d ? '—' : !wdRunning ? 'Not running' : d.watchdog!.healthy ? 'Healthy' : 'Stale'}
              sub={d?.watchdog ? `heartbeat ${fmt(d.watchdog.heartbeat_age_s, 2, 's')} · timeout ${d.watchdog.timeout_s} s` : 'separate process'} />
            <Status icon={Database} label="Event database" ok={d?.database.ok} value={d ? (d.database.ok ? 'Available' : 'Unavailable') : '—'}
              sub={d?.database.path ?? 'checking'} mono />
          </div>
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="Kernel modules and tools" subtitle="What the testbed needs from Linux."
          right={d && <Badge tone={d.dependencies.ok ? 'good' : 'bad'}>{d.dependencies.ok ? 'all present' : 'missing dependencies'}</Badge>}>
          {!d ? <Skeleton className="h-40" /> : (
            <div className="space-y-4">
              {kinds.map(kind => (
                <div key={kind}>
                  <div className="mb-2 text-[13px] font-medium text-ink3">{kind.charAt(0).toUpperCase() + kind.slice(1)}s</div>
                  <div className="flex flex-wrap gap-1.5">
                    {deps.filter(i => i.kind === kind).map(i => {
                      const ok = i.status === 'available' || i.status === 'loaded';
                      return (
                        <span key={i.name} title={`${i.status}${i.package ? ` · package ${i.package}` : ''}`}
                          className={cn('inline-flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3 text-[13px] font-medium', ok ? 'bg-white/70 text-ink' : 'bg-bad-soft text-bad')}>
                          <span className={cn('flex h-4 w-4 items-center justify-center rounded-full text-white', ok ? 'bg-good-dot' : 'bg-bad-dot')}>
                            {ok ? <Check size={10} strokeWidth={3.5} /> : <X size={10} strokeWidth={3.5} />}
                          </span>
                          <span className="font-mono text-[12.5px]">{i.name}</span>
                          {!ok && <span className="text-[12px]">{i.status}</span>}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Host" subtitle="The machine the testbed runs on.">
          {!d ? <Skeleton className="h-40" /> : (
            <div>
              {Object.entries(d.dependencies.system).map(([k, v]) => <Row key={k} k={k} v={String(v)} />)}
              <Row k="API" v={`${d.api.host}:${d.api.port} · token ${d.api.auth ? 'required' : 'not set'}`} />
              <Row k="Event database" v={d.database.ok ? d.database.path : 'unavailable'} mono />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function Status({ icon: Icon, label, ok, value, sub, mono }: { icon: typeof Cpu; label: string; ok?: boolean; value: string; sub: string; mono?: boolean }) {
  const tone: Tone = ok === undefined ? 'muted' : ok ? 'good' : 'bad';
  return (
    <div className="min-w-0 bg-white/45 p-5">
      <div className="flex items-center gap-2 text-[14px] font-medium text-ink2">
        <Icon size={15} className={tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-ink3'} />{label}
      </div>
      <div className={cn('display mt-1.5 flex items-center gap-2 text-[24px] font-semibold leading-tight', tone === 'bad' ? 'text-bad' : 'text-ink')}>
        {value}{tone === 'good' && <Dot tone="good" pulse />}
      </div>
      <div className={cn('mt-1 truncate text-[13px] text-ink3', mono && 'font-mono text-[12px]')} title={sub}>{sub}</div>
    </div>
  );
}
