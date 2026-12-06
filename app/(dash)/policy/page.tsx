'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, ChevronRight, Layers, RotateCcw, ShieldCheck, ShieldX, Terminal } from 'lucide-react';
import { Badge, Button, Card, Disclosure, Empty, Offline, Row, Skeleton, Stepper, type Tone } from '@/components/ui';
import { api, ApiError, clock, usePoll, type Plan } from '@/lib/api';
import { cn } from '@/lib/utils';

type Current = { plan: Plan | null; readback_ok: boolean; readback_problems: string[]; snapshot_hash: string;
  kernel: Record<string, { qdisc: unknown[]; class: Record<string, { rate_mbps: number; ceil_mbps: number }>; filter: string[] } | unknown> };
type Verification = { policy_id: string; reason: string; outcome: string | null; plan: Plan;
  steps: ({ step: string; ok: boolean; t: number } & Record<string, unknown>)[] };
type Cmd = { t: number; ns: string | null; argv: string[]; rc: number | null; ms: number; err: string };
type KDir = { qdisc: { kind: string; handle: string; parent?: string; root?: boolean }[]; class: Record<string, { rate_mbps: number; ceil_mbps: number }>; filter: string[] };

const outcomeTone = (o: string | null): Tone => o === 'committed' ? 'good' : o === 'rolled_back' ? 'warn' : o === 'rejected' ? 'bad' : 'info';

export default function PolicyPage() {
  const cur = usePoll<Current>('/api/policies/current', 2000);
  const hist = usePoll<Verification[]>('/api/policies/history', 2000);
  const cmds = usePoll<Cmd[]>('/api/commands?n=60', 2000);
  const settings = usePoll<Record<string, number>>('/api/settings', 0);
  const [rate, setRate] = useState(40);
  const [note, setNote] = useState<{ tone: Tone; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const min = settings.data?.min_rate_mbps ?? 5;
  const max = settings.data?.max_rate_mbps ?? 200;

  const validate = async () => {
    try {
      const r = await api<{ valid: boolean; violations: string[] }>('/api/policies/validate', { method: 'POST', json: { rate_dl_mbps: rate } });
      setNote(r.valid ? { tone: 'good', text: `Plan at ${rate} Mbps passes the safety shield.` } : { tone: 'bad', text: `Shield would reject: ${r.violations.join('; ')}` });
    } catch (e) { setNote({ tone: 'bad', text: e instanceof ApiError ? e.message : 'controller unreachable' }); }
  };
  const apply = async () => {
    try {
      await api('/api/policies/apply', { method: 'POST', json: { rate_dl_mbps: rate } });
      setNote({ tone: 'info', text: `Submitted ${rate} Mbps for verification. The adaptive estimator may change the rate again afterwards.` });
    } catch (e) { setNote({ tone: 'bad', text: e instanceof ApiError ? e.message : 'controller unreachable' }); }
  };

  const k = cur.data?.kernel as Record<string, KDir> | undefined;
  const plan = cur.data?.plan;
  const history = hist.data ?? [];
  const counts = history.reduce<Record<string, number>>((a, v) => { const o = v.outcome ?? 'verifying'; a[o] = (a[o] ?? 0) + 1; return a; }, {});
  const failedCmds = (cmds.data ?? []).filter(c => c.rc !== 0 && c.rc !== null).length;

  return (
    <div className="space-y-4">
      <Offline error={cur.error} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card title="Plan in force" subtitle="What the router is enforcing right now, confirmed by reading the kernel back."
          right={cur.data && (
            <Badge tone={cur.data.readback_ok ? 'good' : 'bad'} dot>{cur.data.readback_ok ? 'Kernel read-back matches' : 'Read-back mismatch'}</Badge>
          )}>
          {!cur.data ? <Skeleton className="h-40" /> : !plan ? <Empty compact>No plan applied.</Empty> : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <RateTile icon={<ArrowDown size={16} />} label="Download shaper" where="r-lan egress" value={plan.rate_dl} />
                <RateTile icon={<ArrowUp size={16} />} label="Upload shaper" where="r-wan egress" value={plan.rate_ul} />
              </div>
              <div className="mt-3">
                <Row k="Mode" v={<span className="uppercase">{plan.mode}</span>} />
                <Row k="Leases in plan" v={plan.intents.join(', ') || 'none'} />
                <Row k="IPv4 / IPv6" v="both (nftables inet family, conntrack marks)" />
                <Row k="Snapshot hash" v={cur.data.snapshot_hash} mono />
              </div>
              {cur.data.readback_problems.length > 0 && (
                <div className="mt-3 rounded-[12px] bg-bad-soft px-3 py-2 text-[13px] text-bad">{cur.data.readback_problems.join('; ')}</div>
              )}
            </>
          )}
        </Card>

        <Card title="Set the shaper by hand" subtitle="Your rate goes through the same shield and verify loop as the controller's own changes.">
          <div className="flex items-baseline gap-2">
            <span className="display num relative inline-block shrink-0 text-[52px] font-semibold leading-none">
              <span aria-hidden className="invisible block whitespace-pre px-1">{rate || '0'}</span>
              <input type="text" inputMode="numeric" size={1} aria-label="Shaper rate in Mbps"
                className="absolute inset-0 h-full w-full min-w-0 rounded-lg bg-transparent px-1 text-ink outline-none transition-colors focus:bg-white/70"
                value={rate} onChange={e => { setRate(Number(e.target.value.replace(/[^0-9]/g, '').slice(0, 4)) || 0); setNote(null); }} />
            </span>
            <span className="text-[20px] font-medium text-ink2">Mbps</span>
            <div className="ml-auto flex flex-wrap justify-end gap-1.5">
              {[20, 40, 60, 80, 95].filter(p => p >= min && p <= max).map(p => (
                <button key={p} type="button" onClick={() => { setRate(p); setNote(null); }}
                  className={cn('press num rounded-full px-3 py-1 text-[13px] font-medium', rate === p ? 'bg-accent text-white' : 'bg-fill text-ink2 hover:text-ink')}>{p}</button>
              ))}
            </div>
          </div>
          <input type="range" className="slider mt-4 w-full" min={min} max={max} step={1} value={Math.min(max, Math.max(min, rate))}
            aria-label="Shaper rate slider" onChange={e => { setRate(Number(e.target.value)); setNote(null); }}
            style={{ background: `linear-gradient(to right, #0071e3 ${((rate - min) / (max - min)) * 100}%, rgba(118,118,128,.16) 0)` }} />
          <div className="num mt-1.5 flex justify-between text-[12px] text-ink3"><span>{min} Mbps</span><span>{max} Mbps</span></div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={validate}><ShieldCheck size={15} />Validate</Button>
            <Button tone="primary" onClick={apply}>Apply with verification</Button>
          </div>
          <ol className="mt-6 overflow-hidden rounded-[16px] bg-white/55">
            {[
              { icon: ShieldCheck, title: 'Shield check', text: 'Rejected if outside the safe bounds.' },
              { icon: Layers, title: 'Apply and read back', text: 'Written to the kernel, then read back to confirm.' },
              { icon: RotateCcw, title: 'Verify or roll back', text: 'Rolled back if it makes things worse.' },
            ].map((s, i) => (
              <li key={s.title} className={cn('flex items-center gap-3 px-4 py-3', i > 0 && 'border-t border-hair')}>
                <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">{i + 1}</span>
                <s.icon size={16} className="shrink-0 text-ink3" />
                <span className="min-w-0 text-[14px]"><b className="font-semibold text-ink">{s.title}.</b> <span className="text-ink2">{s.text}</span></span>
              </li>
            ))}
          </ol>
          {note && (
            <div className={cn('page-in mt-4 flex items-start gap-2 rounded-[12px] px-3 py-2.5 text-[14px]',
              note.tone === 'good' ? 'bg-good-soft text-good' : note.tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-accent-soft text-accent')}>
              {note.tone === 'bad' ? <ShieldX size={16} className="mt-px shrink-0" /> : <CheckCircle2 size={16} className="mt-px shrink-0" />}{note.text}
            </div>
          )}
        </Card>
      </div>

      <Card title="Change history" subtitle="Snapshot → apply → read back → verify → commit, or roll back if it made things worse."
        right={history.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(counts).map(([o, n]) => <Badge key={o} tone={outcomeTone(o)}>{n} {o.replace('_', ' ')}</Badge>)}
          </div>
        )}>
        {!hist.data ? <Skeleton className="h-12" /> : !history.length ? (
          <Empty compact icon={<ShieldCheck size={18} />}>No verified changes yet. They appear here when the controller adjusts the shaper, a lease is granted, or a fault is injected.</Empty>
        ) : (
          <div className="overflow-hidden rounded-[16px] bg-white/55">
            {history.map((v, i) => {
              const isOpen = open === v.policy_id;
              return (
                <div key={v.policy_id} className={cn(i > 0 && 'border-t border-hair')}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : v.policy_id)}
                    className="press flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/70">
                    <ChevronRight size={15} className={cn('chev shrink-0 text-ink3', isOpen && 'rotate-90')} />
                    <span className="num w-[78px] shrink-0 font-mono text-[12px] text-ink3">{clock(v.steps[0]?.t ?? 0)}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] text-ink"><span className="font-mono text-[12px] text-ink3">{v.policy_id}</span> · {v.reason}</span>
                    <span className="hidden gap-1 sm:flex">
                      {v.steps.map((s, j) => <span key={j} title={s.step} className={cn('h-1.5 w-4 rounded-full', !s.ok ? 'bg-bad-dot' : s.step === 'rolled_back' ? 'bg-warn-dot' : 'bg-good-dot')} />)}
                    </span>
                    <Badge tone={outcomeTone(v.outcome)}>{v.outcome ?? 'verifying'}</Badge>
                  </button>
                  {isOpen && (
                    <div className="page-in border-t border-hair px-4 pb-4 pt-3">
                      <Stepper small steps={v.steps} />
                      <div className="mt-3 space-y-1">
                        {v.steps.map((s, j) => {
                          const { step, ok, t, ...rest } = s;
                          return (
                            <div key={j} className="flex gap-3 text-[13px]">
                              <span className="num w-[78px] shrink-0 font-mono text-ink3">{clock(t)}</span>
                              <span className={cn('w-[100px] shrink-0 font-medium', ok ? 'text-good' : 'text-bad')}>{step}</span>
                              <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-[12px] text-ink2">{JSON.stringify(rest)}</code>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Kernel state" subtitle="Queueing disciplines, classes and filters read back from the router namespace.">
        {!k ? <Skeleton className="h-24" /> : (
          <div className="grid gap-3 md:grid-cols-2">
            {(['dl', 'ul'] as const).map(d => (
              <div key={d} className="rounded-[16px] bg-white/55 p-4">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                  {d === 'dl' ? <ArrowDown size={14} className="text-accent" /> : <ArrowUp size={14} className="text-accent" />}
                  {d === 'dl' ? 'r-lan (download)' : 'r-wan (upload)'}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {k[d].qdisc.map((q, i) => <span key={i} className="rounded-full bg-fill px-2.5 py-0.5 font-mono text-[12px] text-ink">{q.kind} {q.handle}</span>)}
                </div>
                {(Object.keys(k[d].class).length > 0 || k[d].filter.length > 0) && (
                  <Disclosure className="mt-2" summary={`${Object.keys(k[d].class).length} classes · ${k[d].filter.length} filters`}>
                    {Object.keys(k[d].class).length > 0 && (
                      <table className="w-full font-mono text-[12px]"><tbody>
                        {Object.entries(k[d].class).map(([h, c]) => (
                          <tr key={h} className="border-b border-hair last:border-0">
                            <td className="py-1 text-ink">{h}</td><td className="num text-right text-ink2">rate {c.rate_mbps.toFixed(3)}</td><td className="num text-right text-ink2">ceil {c.ceil_mbps.toFixed(1)} Mbit</td>
                          </tr>
                        ))}
                      </tbody></table>
                    )}
                    {k[d].filter.length > 0 && <pre className="scroll-thin mt-2 max-h-28 overflow-auto rounded-[10px] bg-fill2 p-2 font-mono text-[12px] text-ink2">{k[d].filter.join('\n')}</pre>}
                  </Disclosure>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <section className="glass-dark overflow-hidden rounded-[22px] text-white">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Terminal size={16} className="text-white/60" />
            <h2 className="display text-[16px] font-semibold">Commands run by the restricted adapter</h2>
          </div>
          <div className="flex items-center gap-2 text-[13px] text-white/50">
            <span>Allow-listed programs, argv only, testbed namespaces only</span>
            {failedCmds > 0 && <span className="rounded-full bg-[rgba(255,59,48,.25)] px-2 py-0.5 font-medium text-[#ff6961]">{failedCmds} failed</span>}
          </div>
        </header>
        {!cmds.data?.length ? <div className="px-6 py-6 text-[14px] text-white/50">No commands yet.</div> : (
          <div className="scroll-thin max-h-72 overflow-auto px-5 py-3 font-mono text-[12.5px] leading-relaxed sm:px-6">
            {cmds.data.map((c, i) => (
              <div key={i} className="flex gap-3 rounded px-1 hover:bg-white/5">
                <span className="num shrink-0 text-white/35">{clock(c.t)}</span>
                <span className={cn('w-[60px] shrink-0', c.rc === 0 || c.rc === null ? 'text-[#30d158]' : 'text-[#ff6961]')}>{c.rc === null ? 'spawn' : `rc=${c.rc}`}</span>
                <span className="w-[84px] shrink-0 text-[#64d2ff]">{c.ns ?? 'host'}</span>
                <span className="min-w-0 flex-1 break-all text-white/85">{c.argv.join(' ')}</span>
                {c.err && c.rc !== 0 && <span className="text-[#ff6961]">{c.err}</span>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function RateTile({ icon, label, where, value }: { icon: React.ReactNode; label: string; where: string; value: number }) {
  return (
    <div className="rounded-[18px] bg-white/60 p-4">
      <div className="flex items-center gap-2 text-[14px] font-medium text-ink2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-accent">{icon}</span>{label}
      </div>
      <div className="display num mt-2 text-[36px] font-semibold leading-none text-ink">{value}<span className="ml-1 text-[16px] font-medium text-ink2">Mbps</span></div>
      <div className="mt-1 text-[13px] text-ink3">{where}</div>
    </div>
  );
}
