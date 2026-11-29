'use client';

import { useState } from 'react';
import { Badge, Button, Card, Empty, Offline } from '@/components/ui';
import { api, ApiError, clock, usePoll, type Plan } from '@/lib/api';

type Current = { plan: Plan | null; readback_ok: boolean; readback_problems: string[]; snapshot_hash: string;
  kernel: Record<string, { qdisc: unknown[]; class: Record<string, { rate_mbps: number; ceil_mbps: number }>; filter: string[] } | unknown> };
type Verification = { policy_id: string; reason: string; outcome: string | null; plan: Plan;
  steps: ({ step: string; ok: boolean; t: number } & Record<string, unknown>)[] };
type Cmd = { t: number; ns: string | null; argv: string[]; rc: number | null; ms: number; err: string };

export default function PolicyPage() {
  const cur = usePoll<Current>('/api/policies/current', 2000);
  const hist = usePoll<Verification[]>('/api/policies/history', 2000);
  const cmds = usePoll<Cmd[]>('/api/commands?n=60', 2000);
  const [rate, setRate] = useState(40);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const validate = async () => {
    try {
      const r = await api<{ valid: boolean; violations: string[] }>('/api/policies/validate', { method: 'POST', json: { rate_dl_mbps: rate } });
      setNote(r.valid ? `Plan at ${rate} Mbps passes the safety shield.` : `Shield would reject: ${r.violations.join('; ')}`);
    } catch (e) { setNote(e instanceof ApiError ? e.message : 'controller unreachable'); }
  };
  const apply = async () => {
    try {
      await api('/api/policies/apply', { method: 'POST', json: { rate_dl_mbps: rate } });
      setNote(`Submitted ${rate} Mbps for verification. The adaptive estimator may change the rate again afterwards.`);
    } catch (e) { setNote(e instanceof ApiError ? e.message : 'controller unreachable'); }
  };

  const k = cur.data?.kernel as Record<string, { qdisc: { kind: string; handle: string; parent?: string; root?: boolean }[]; class: Record<string, { rate_mbps: number; ceil_mbps: number }>; filter: string[] }> | undefined;

  return (
    <div className="space-y-4">
      <Offline error={cur.error} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Current plan" right={cur.data && <Badge tone={cur.data.readback_ok ? 'ok' : 'bad'}>{cur.data.readback_ok ? 'kernel read-back matches' : 'read-back mismatch'}</Badge>}>
          {!cur.data?.plan ? <Empty>No plan applied.</Empty> : (
            <div className="space-y-1 text-[12px]">
              <Row k="Mode" v={cur.data.plan.mode} />
              <Row k="Download shaper (r-lan egress)" v={`${cur.data.plan.rate_dl} Mbps`} />
              <Row k="Upload shaper (r-wan egress)" v={`${cur.data.plan.rate_ul} Mbps`} />
              <Row k="Snapshot hash" v={<code className="font-mono">{cur.data.snapshot_hash}</code>} />
              <Row k="Leases in plan" v={cur.data.plan.intents.join(', ') || 'none'} />
              <Row k="IPv4 / IPv6" v="both (nftables inet family, conntrack marks)" />
              {cur.data.readback_problems.length > 0 && <div className="text-[var(--coral)]">{cur.data.readback_problems.join('; ')}</div>}
            </div>
          )}
        </Card>
        <Card title="Kernel state (read back)" className="xl:col-span-2">
          {!k ? <Empty>—</Empty> : (
            <div className="grid gap-3 md:grid-cols-2">
              {(['dl', 'ul'] as const).map(d => (
                <div key={d} className="text-[11px]">
                  <div className="mb-1 font-semibold">{d === 'dl' ? 'r-lan (download)' : 'r-wan (upload)'}</div>
                  <div className="text-[var(--text-secondary)]">qdiscs: {k[d].qdisc.map(q => `${q.kind} ${q.handle}`).join(', ')}</div>
                  {Object.keys(k[d].class).length > 0 && (
                    <table className="mt-1 w-full font-mono"><tbody>
                      {Object.entries(k[d].class).map(([h, c]) => <tr key={h}><td>{h}</td><td className="text-right">rate {c.rate_mbps.toFixed(3)}</td><td className="text-right">ceil {c.ceil_mbps.toFixed(1)} Mbit</td></tr>)}
                    </tbody></table>)}
                  {k[d].filter.length > 0 && <pre className="mt-1 max-h-24 overflow-auto rounded bg-[var(--surface-soft)] p-1.5">{k[d].filter.join('\n')}</pre>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title="Manual shaper rate (goes through the same verify loop)">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <input type="number" className="w-28 rounded-md border border-[var(--border-color)] px-2 py-1.5" value={rate} onChange={e => setRate(Number(e.target.value))} />
          <span>Mbps</span>
          <Button onClick={validate}>Validate</Button>
          <Button tone="primary" onClick={apply}>Apply with verification</Button>
          {note && <span className="text-[var(--text-secondary)]">{note}</span>}
        </div>
      </Card>

      <Card title="Policy change history">
        {!hist.data?.length ? <Empty>No verified changes yet.</Empty> : (
          <div className="space-y-2">
            {hist.data.map(v => (
              <div key={v.policy_id} className="rounded-md border border-[var(--border-color)] text-[12px]">
                <button className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left" onClick={() => setOpen(open === v.policy_id ? null : v.policy_id)}>
                  <span><span className="font-mono text-[11px] text-[var(--text-secondary)]">{v.policy_id}</span> · {v.reason}</span>
                  <Badge tone={v.outcome === 'committed' ? 'ok' : v.outcome === 'rolled_back' ? 'warn' : v.outcome === 'rejected' ? 'bad' : 'info'}>{v.outcome ?? 'verifying'}</Badge>
                </button>
                {open === v.policy_id && (
                  <div className="border-t border-[var(--border-color)] px-3 py-2">
                    {v.steps.map((s, i) => {
                      const { step, ok, t, ...rest } = s;
                      return (
                        <div key={i} className="flex gap-2 py-0.5">
                          <span className="w-16 font-mono text-[11px] text-[var(--text-secondary)]">{clock(t)}</span>
                          <Badge tone={ok ? 'ok' : 'bad'}>{step}</Badge>
                          <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-[11px] text-[var(--text-secondary)]">{JSON.stringify(rest)}</code>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Recent commands run by the restricted adapter" right={<span className="text-[11px] text-[var(--text-secondary)]">argv lists, allow-listed programs, testbed namespaces only</span>}>
        {!cmds.data?.length ? <Empty>—</Empty> : (
          <div className="max-h-72 overflow-auto font-mono text-[11px]">
            {cmds.data.map((c, i) => (
              <div key={i} className="flex gap-2 border-b border-[var(--surface-soft)] py-0.5">
                <span className="text-[var(--text-secondary)]">{clock(c.t)}</span>
                <span className={c.rc === 0 || c.rc === null ? 'text-[var(--teal)]' : 'text-[var(--coral)]'}>{c.rc === null ? 'spawn' : `rc=${c.rc}`}</span>
                <span className="text-[var(--text-secondary)]">{c.ns ?? 'host'}</span>
                <span className="min-w-0 flex-1 break-all">{c.argv.join(' ')}</span>
                {c.err && c.rc !== 0 && <span className="text-[var(--coral)]">{c.err}</span>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-3 border-b border-[var(--surface-soft)] py-1"><span className="text-[var(--text-secondary)]">{k}</span><span className="text-right font-medium">{v}</span></div>;
}
