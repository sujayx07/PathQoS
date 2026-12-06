'use client';

import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Download, ExternalLink, FlaskConical, Gamepad2, Phone, TrendingDown, Trophy } from 'lucide-react';
import { CompareBars, TimeChart } from '@/components/charts';
import { Badge, Card, Disclosure, Empty, Offline, Segmented, Skeleton } from '@/components/ui';
import { API, usePoll } from '@/lib/api';
import { ARM_INFO, armName, HEADLINE, METRIC_INFO, SCENARIO_INFO, smart } from '@/lib/labels';
import { cn } from '@/lib/utils';

type Cell = { median: number | null; ci95: [number, number] | null; n: number };
type ArmBlock = { n: number; seeds: number[]; recovered_runs?: number } & Record<string, Cell | number | number[]>;
type Summary = {
  generated: string;
  scenarios: Record<string, { title: string; arms: Record<string, ArmBlock> }>;
  aa: { runs: number; median_ms: number; std_ms: number; noise_band_ms: number; definition: string } | Record<string, never>;
  classifier?: { ml_macro_f1: number; ml_gated_macro_f1: number; ml_unknown_rate: number; ml_ece: number; rules_macro_f1: number;
    rules_unknown_rate: number; tau: number; dataset: { flows: number; seed: number; source: string }; model: { type: string }; note: string };
  manifest?: { arms: string[]; seeds: number[]; aa: number; wall_minutes: number; finished: string; seeds_note?: string };
  faults?: { trials: number; bad_rate_rolled_back: number; bad_rate_detect_s: number; bad_rate_restore_s: number; watchdog_safe_state_s: number; watchdog_timeout_s: number };
};

const METRICS: Record<string, [string, string][]> = {
  s1_iso_call: [['call_p95_ms', 'Call p95 one-way delay (ms)'], ['call_late_transient_pct', 'Late call packets, first 30 s (%)'],
    ['call_late_steady_pct', 'Late call packets, after 30 s (%)'], ['bulk_pct_of_link', 'Bulk throughput (% of link)'], ['voice_mos', 'Voice MOS (E-model est.)']],
  s2_wan_drop: [['drop_peak_ms', 'Peak call delay in drop (ms)'], ['drop_late_pct', 'Late call packets in drop (%)'],
    ['recovery_s', 'Time to recover (s)'], ['bulk_mbps', 'Bulk throughput (Mbps)'], ['rate_changes_per_min', 'Rate changes / min']],
  s3_tv_gaming: [['game_rtt_p95_ms', 'Gaming p95 RTT (ms)'], ['game_late_pct', 'Late game packets (%)'], ['tv_min_mbps', 'Lowest TV (Mbps)'],
    ['jain_tvs', 'Jain index, 3 TVs'], ['jain_demand_norm', 'Jain, demand-normalised']],
};
const COMMON: [string, string][] = [['controller_cpu_pct', 'Controller CPU (%)'], ['live_class_accuracy_pct', 'Live classification accuracy (%)']];

export default function Experiments() {
  const { data, error } = usePoll<Summary>('/api/results/summary', 0);
  const [replay, setReplay] = useState({ scenario: 's2_wan_drop', arm: 'pathqos' });
  const [sc, setSc] = useState('s1_iso_call');
  const scenarioKeys = data ? Object.keys(data.scenarios) : [];
  const active = data?.scenarios[sc] ? sc : scenarioKeys[0];

  return (
    <div className="space-y-4">
      {error && !error.startsWith('404') && <Offline error={error} />}

      {!data ? (
        error ? (
          <Card>
            <Empty icon={<FlaskConical size={22} />}>
              Not measured yet. Stop the live daemon, then run <code className="rounded bg-fill px-1.5 font-mono text-[13px]">sudo ./demo.sh all</code> inside Linux.<br />
              Results appear here from <code className="font-mono text-[13px]">results/summary.json</code>.
            </Empty>
          </Card>
        ) : <Skeleton className="h-64 rounded-[22px]" />
      ) : (
        <>
          <Overview data={data} />
          <KeyFindings data={data} onOpen={setSc} />

          <Card id="results" title="Results by scenario" subtitle="Median across paired seeds. Each bar is one control mode; the best value is marked green."
            right={<Segmented ariaLabel="Scenario" value={active} onChange={setSc}
              options={scenarioKeys.map(k => ({ value: k, label: SCENARIO_INFO[k]?.short ?? k, title: data.scenarios[k].title }))} />}>
            {active && <ScenarioView id={active} block={data.scenarios[active]} noise={'runs' in data.aa ? data.aa.noise_band_ms : null} />}
          </Card>

          <div className="grid gap-4 xl:grid-cols-3">
            <ClassifierCard c={data.classifier} />
            <NoiseCard aa={data.aa} />
            <FaultCard f={data.faults} />
          </div>

          <Replay sel={replay} setSel={setReplay} arms={data.manifest?.arms ?? []} />
        </>
      )}
    </div>
  );
}

function Overview({ data }: { data: Summary }) {
  const m = data.manifest;
  return (
    <section className="glass overflow-hidden rounded-[26px]">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="p-6 sm:p-7">
          <div className="text-[14px] font-medium text-ink2">Batch experiments</div>
          <div className="display mt-1.5 text-[32px] font-bold leading-tight text-ink">Five control modes, three household scenarios.</div>
          <p className="mt-2 text-[15px] leading-snug text-ink2">
            Each scenario was replayed under every mode. Generated {data.generated}.
            {m && <> {m.wall_minutes} min of runs, seeds {m.seeds.join(', ')}.</>}
          </p>
          {m?.seeds_note && <p className="mt-1 text-[13px] text-ink3">{m.seeds_note}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <a href={`${API}/api/results/report`} target="_blank" rel="noreferrer"
              className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[14px] font-medium text-white hover:bg-black">
              Open report.html<ExternalLink size={13} />
            </a>
            <a href={`${API}/api/results/runs.csv`}
              className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-fill px-4 text-[14px] font-medium text-ink hover:bg-[rgba(118,118,128,.2)]">
              <Download size={14} />Raw runs.csv
            </a>
          </div>
        </div>
        <div className="grid gap-px bg-[rgba(60,60,67,.08)] sm:grid-cols-5 lg:border-l lg:border-white/60">
          {(m?.arms ?? Object.keys(ARM_INFO)).map((a, i) => (
            <div key={a} className="flex flex-col bg-white/45 p-4">
              <div className="flex items-center gap-2">
                <span className="num flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold text-white" style={{ background: ARM_INFO[a]?.color ?? '#8e8e93' }}>{i + 1}</span>
                {a === 'pathqos' && <Badge tone="info" className="!px-2 !py-0 text-[11px]">this project</Badge>}
              </div>
              <div className="mt-3 text-[15px] font-semibold text-ink">{armName(a)}</div>
              <div className="mt-1 text-[13px] leading-snug text-ink2">{ARM_INFO[a]?.short}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const SCENARIO_ICON: Record<string, { icon: typeof Phone; color: string }> = {
  s1_iso_call: { icon: Phone, color: '#34c759' }, s2_wan_drop: { icon: TrendingDown, color: '#ff9f0a' }, s3_tv_gaming: { icon: Gamepad2, color: '#ff375f' },
};

function KeyFindings({ data, onOpen }: { data: Summary; onOpen: (sc: string) => void }) {
  const ids = Object.keys(data.scenarios);
  const med = (sc: string, a: string, k: string) => (data.scenarios[sc].arms[a]?.[k] as Cell | undefined)?.median ?? null;
  return (
    <div>
      <div className="mb-3 px-1">
        <h2 className="display text-[24px] font-semibold text-ink">Key findings</h2>
        <p className="text-[15px] text-ink2">PathQoS compared with no shaping (FIFO) in each scenario. Click a card for the full comparison.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {ids.map(sc => {
          const { icon: Icon, color } = SCENARIO_ICON[sc] ?? { icon: FlaskConical, color: '#8e8e93' };
          const metrics = (HEADLINE[sc] ?? []).slice(0, 2);
          return (
            <button key={sc} type="button" onClick={() => { onOpen(sc); document.getElementById('results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
              className="glass lift press group rounded-[22px] p-5 text-left">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-[12px] text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,.25),0_6px_14px_-6px_rgba(0,0,0,.35)]" style={{ background: `linear-gradient(180deg, ${color}, ${color}d9)` }}><Icon size={21} strokeWidth={2.2} /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-[17px] font-semibold text-ink">{SCENARIO_INFO[sc]?.short ?? sc}</div>
                  <div className="truncate text-[13px] text-ink3">{data.scenarios[sc].title}</div>
                </div>
                <ChevronRight size={18} className="text-ink3 transition-transform group-hover:translate-x-0.5" />
              </div>
              <div className="mt-4 space-y-3">
                {metrics.map(k => {
                  const info = METRIC_INFO[k];
                  const pq = med(sc, 'pathqos', k);
                  const fifo = med(sc, 'fifo', k);
                  const arms = Object.keys(data.scenarios[sc].arms);
                  const vals = arms.map(a => [a, med(sc, a, k)] as const).filter((x): x is readonly [string, number] => x[1] != null);
                  const best = vals.length ? vals.reduce((b, x) => (info.better === 'low' ? x[1] < b[1] : x[1] > b[1]) ? x : b) : null;
                  const factor = pq != null && fifo != null && pq > 0 && fifo > 0 ? (info.better === 'low' ? fifo / pq : pq / fifo) : null;
                  return (
                    <div key={k} className="rounded-[16px] bg-white/60 p-3.5">
                      <div className="text-[13px] font-medium text-ink2">{info.label}</div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="display num text-[30px] font-semibold leading-none text-ink">{pq == null ? '—' : smart(pq)}</span>
                        <span className="text-[14px] text-ink2">{pq == null ? (k === 'recovery_s' ? 'did not recover' : '') : info.unit}</span>
                        {factor != null && factor >= 1.15 && (
                          <span className="ml-auto rounded-full bg-good-soft px-2.5 py-0.5 text-[13px] font-semibold text-good">{factor >= 10 ? factor.toFixed(0) : factor.toFixed(1)}× {info.better === 'low' ? 'lower' : 'higher'}</span>
                        )}
                        {factor != null && factor < 1 / 1.15 && <span className="ml-auto rounded-full bg-warn-soft px-2.5 py-0.5 text-[13px] font-semibold text-warn">trade-off</span>}
                      </div>
                      <div className="mt-1.5 text-[13px] text-ink3">
                        No shaping: {fifo == null ? (k === 'recovery_s' ? 'did not recover' : 'not measured') : `${smart(fifo)} ${info.unit}`}
                        {best && <> · Best: {armName(best[0])}</>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ScenarioView({ id, block, noise }: { id: string; block: Summary['scenarios'][string]; noise: number | null }) {
  const arms = Object.keys(block.arms);
  const keys = [...(METRICS[id] ?? []), ...COMMON];
  const headline = (HEADLINE[id] ?? []).filter(k => keys.some(([kk]) => kk === k));
  const others = keys.map(([k]) => k).filter(k => !headline.includes(k));
  const cell = (a: string, k: string) => block.arms[a][k] as Cell | undefined;
  const rowsFor = (k: string) => arms.map(a => ({
    key: a, label: armName(a), color: ARM_INFO[a]?.color ?? '#8e8e93', highlight: a === 'pathqos',
    value: cell(a, k)?.median ?? null, note: k === 'recovery_s' ? 'did not recover' : undefined,
  }));

  return (
    <div className="page-in" key={id}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="display text-[22px] font-semibold text-ink">{block.title}</div>
          <p className="mt-0.5 max-w-[70ch] text-[15px] text-ink2">{SCENARIO_INFO[id]?.story}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {arms.map(a => <Badge key={a}>{armName(a)} n={block.arms[a].n}</Badge>)}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {headline.map(k => <MetricCard key={k} k={k} rows={rowsFor(k)} big />)}
      </div>

      {id === 's2_wan_drop' && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[14px] bg-white/55 px-4 py-3 text-[14px]">
          <span className="font-medium text-ink">Runs that recovered during the download</span>
          <span className="flex flex-wrap gap-1.5">
            {arms.map(a => <Badge key={a} tone={(block.arms[a].recovered_runs as number) > 0 ? 'good' : 'muted'}>{armName(a)} {block.arms[a].recovered_runs as number} / {block.arms[a].n}</Badge>)}
          </span>
        </div>
      )}

      <Disclosure className="mt-5" summary={`${others.length} more metrics`}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {others.map(k => <MetricCard key={k} k={k} rows={rowsFor(k)} />)}
        </div>
      </Disclosure>

      <Disclosure className="mt-2" summary="Full table with 95 % bootstrap intervals">
        <div className="scroll-thin overflow-auto rounded-[16px] bg-white/55">
          <table className="w-full text-[14px]">
            <thead><tr className="text-[12px] text-ink3">
              <th className="px-4 py-2.5 text-left font-medium">Metric</th>
              {arms.map(a => <th key={a} className={cn('px-3 text-right font-medium', a === 'pathqos' && 'text-accent')}>{armName(a)} <span className="font-normal">n={block.arms[a].n}</span></th>)}
            </tr></thead>
            <tbody>
              {keys.map(([key, label]) => (
                <tr key={key} className="border-t border-hair">
                  <td className="px-4 py-2 text-ink2">{label}</td>
                  {arms.map(a => {
                    const c = cell(a, key);
                    return (
                      <td key={a} className={cn('num px-3 py-2 text-right', a === 'pathqos' && 'bg-accent-soft/60')}>
                        {!c || c.median == null ? <span className="text-ink3">{key === 'recovery_s' ? 'did not recover' : 'not measured'}</span>
                          : <><span className="font-medium text-ink">{smart(c.median)}</span>{c.ci95 && <div className="text-[11px] text-ink3">[{smart(c.ci95[0])}, {smart(c.ci95[1])}]</div>}</>}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {id === 's2_wan_drop' && (
                <tr className="border-t border-hair"><td className="px-4 py-2 text-ink2">Runs that recovered during the download</td>
                  {arms.map(a => <td key={a} className="num px-3 py-2 text-right">{block.arms[a].recovered_runs as number} / {block.arms[a].n}</td>)}</tr>
              )}
            </tbody>
          </table>
        </div>
        {noise != null && <p className="mt-2 text-[13px] text-ink3">Differences in call delay smaller than the A/A noise band ({noise} ms) are not claimed.</p>}
      </Disclosure>
    </div>
  );
}

function MetricCard({ k, rows, big }: { k: string; rows: Parameters<typeof CompareBars>[0]['rows']; big?: boolean }) {
  const info = METRIC_INFO[k] ?? { label: k, unit: '', better: 'low' as const };
  const pq = rows.find(r => r.key === 'pathqos')?.value;
  return (
    <div className={cn('lift rounded-[18px] bg-white/60 p-4', big && 'sm:p-5')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className={cn('font-semibold text-ink', big ? 'text-[16px]' : 'text-[14px]')}>{info.label}</div>
          {info.hint && big && <div className="mt-0.5 text-[13px] leading-snug text-ink3">{info.hint}</div>}
        </div>
        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-fill px-2 py-0.5 text-[12px] font-medium text-ink2">
          {info.better === 'low' ? <ArrowDownRight size={12} /> : <ArrowUpRight size={12} />}{info.better === 'low' ? 'lower' : 'higher'} is better
        </span>
      </div>
      {big && (
        <div className="display num mt-3 text-[32px] font-semibold leading-none text-ink">
          {pq == null ? <span className="text-[19px] text-ink3">—</span> : smart(pq)}
          <span className="ml-1 text-[15px] font-medium text-ink2">{info.unit}</span>
          <span className="ml-2 text-[13px] font-medium text-ink3">PathQoS</span>
        </div>
      )}
      <div className="mt-4"><CompareBars rows={rows} better={info.better} unit={big ? '' : info.unit} /></div>
    </div>
  );
}

function ClassifierCard({ c }: { c: Summary['classifier'] }) {
  return (
    <Card title="Classifier: ML vs rules" subtitle="Offline test on held-out synthetic flows.">
      {!c ? <Empty compact>Run <code className="font-mono">make train</code>.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <ScoreTile label="Rules" value={c.rules_macro_f1} color="#ff9f0a" />
            <ScoreTile label="ML" value={c.ml_macro_f1} color="#0071e3" win={c.ml_macro_f1 > c.rules_macro_f1} />
          </div>
          <div className="mt-1 text-center text-[12px] text-ink3">Macro-F1, 1.0 is perfect</div>
          <table className="mt-3 w-full text-[14px]">
            <thead><tr className="text-[12px] text-ink3"><th className="py-1 text-left font-medium">Measure</th><th className="text-right font-medium">Rules</th><th className="text-right font-medium">ML</th></tr></thead>
            <tbody className="num">
              <tr className="border-t border-hair"><td className="py-2 text-ink2">Macro-F1 with abstention</td><td className="text-right text-ink3">—</td><td className="text-right font-medium">{c.ml_gated_macro_f1.toFixed(3)}</td></tr>
              <tr className="border-t border-hair"><td className="py-2 text-ink2">Unknown rate</td><td className="text-right">{(c.rules_unknown_rate * 100).toFixed(1)} %</td><td className="text-right font-medium">{(c.ml_unknown_rate * 100).toFixed(1)} % <span className="text-ink3">τ {c.tau}</span></td></tr>
              <tr className="border-t border-hair"><td className="py-2 text-ink2">Calibration error (ECE)</td><td className="text-right text-ink3">n/a</td><td className="text-right font-medium">{c.ml_ece.toFixed(3)}</td></tr>
            </tbody>
          </table>
          <p className="mt-3 text-[13px] leading-relaxed text-ink3">{c.dataset.flows} flows, seed {c.dataset.seed}. {c.model.type}. <span className="text-warn">{c.note}</span></p>
        </>
      )}
    </Card>
  );
}

function ScoreTile({ label, value, color, win }: { label: string; value: number; color: string; win?: boolean }) {
  return (
    <div className="relative rounded-[18px] bg-white/60 p-4 text-center">
      {win && <Trophy size={14} className="absolute right-3 top-3 text-warn-dot" />}
      <div className="text-[14px] font-medium text-ink2">{label}</div>
      <div className="display num mt-1 text-[34px] font-semibold leading-none" style={{ color }}>{value.toFixed(2)}</div>
      <div className="mx-auto mt-3 h-1.5 w-full overflow-hidden rounded-full bg-fill">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${value * 100}%`, background: color }} />
      </div>
    </div>
  );
}

function NoiseCard({ aa }: { aa: Summary['aa'] }) {
  return (
    <Card title="A/A noise band" subtitle="Identical runs, to show how much results wobble on their own.">
      {'runs' in aa ? (
        <>
          <div className="rounded-[18px] bg-white/60 p-5">
            <div className="text-[14px] font-medium text-ink2">Noise band</div>
            <div className="display num mt-1 text-[44px] font-semibold leading-none text-ink">{aa.noise_band_ms}<span className="ml-1 text-[17px] font-medium text-ink2">ms</span></div>
            <div className="mt-2 text-[14px] text-ink2">Differences smaller than this are not claimed.</div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Mini label="Runs" value={String(aa.runs)} />
            <Mini label="Call p95 median" value={`${aa.median_ms} ms`} />
            <Mini label="Std deviation" value={`${aa.std_ms} ms`} />
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-ink3">{aa.definition}</p>
        </>
      ) : <Empty compact>No A/A runs.</Empty>}
    </Card>
  );
}

function FaultCard({ f }: { f: Summary['faults'] }) {
  return (
    <Card title="Fault recovery" subtitle="Timed with deliberate faults during batch runs.">
      {!f ? <Empty compact>No fault-injection timings recorded.</Empty> : (
        <div className="space-y-2">
          <TimingRow label="Bad rate detected" value={f.bad_rate_detect_s} max={Math.max(f.bad_rate_detect_s, f.watchdog_safe_state_s)} />
          <TimingRow label="Bad rate restored" value={f.bad_rate_restore_s} max={Math.max(f.bad_rate_detect_s, f.watchdog_safe_state_s)} />
          <TimingRow label="Watchdog safe state" value={f.watchdog_safe_state_s} max={Math.max(f.bad_rate_detect_s, f.watchdog_safe_state_s)} />
          <div className="flex flex-wrap gap-1.5 pt-2">
            <Badge tone={f.bad_rate_rolled_back === f.trials ? 'good' : 'warn'}>rolled back {f.bad_rate_rolled_back} / {f.trials}</Badge>
            <Badge>watchdog timeout {f.watchdog_timeout_s} s</Badge>
          </div>
        </div>
      )}
    </Card>
  );
}

function TimingRow({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div className="rounded-[14px] bg-white/60 px-4 py-3">
      <div className="flex items-baseline justify-between text-[14px]">
        <span className="text-ink2">{label}</span>
        <span className="num font-semibold text-ink">{value.toFixed(2)} <span className="font-normal text-ink3">s</span></span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-fill">
        <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(3, (value / (max || 1)) * 100)}%` }} />
      </div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] bg-white/60 px-2 py-2.5">
      <div className="num text-[16px] font-semibold text-ink">{value}</div>
      <div className="text-[12px] text-ink3">{label}</div>
    </div>
  );
}

function Replay({ sel, setSel, arms }: { sel: { scenario: string; arm: string }; setSel: (s: { scenario: string; arm: string }) => void; arms: string[] }) {
  const { data, error } = usePoll<{ telemetry: Record<string, string>[]; call: { t: number[]; owd: number[] } | null }>(
    `/api/results/run?scenario=${sel.scenario}&arm=${sel.arm}&seed=1`, 0);
  const tel = useMemo(() => (data?.telemetry ?? []).map(r => {
    const o: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(r)) o[k] = v === '' || v === 'None' ? null : Number(v);
    o.x = o.t;
    return o;
  }), [data]);
  const call = useMemo(() => (data?.call ? data.call.t.map((t, i) => ({ x: t, owd: data.call!.owd[i] })) : []), [data]);
  return (
    <Card title="Replay a recorded run" subtitle="Pick a scenario and a mode to see exactly how the run unfolded (seed 1)."
      right={<Badge tone="info" dot>recorded, not live</Badge>}>
      <div className="mb-5 flex flex-wrap gap-3">
        <Segmented ariaLabel="Replay scenario" value={sel.scenario} onChange={v => setSel({ ...sel, scenario: v })}
          options={Object.keys(METRICS).map(s => ({ value: s, label: SCENARIO_INFO[s]?.short ?? s }))} />
        <Segmented ariaLabel="Replay mode" value={sel.arm} onChange={v => setSel({ ...sel, arm: v })}
          options={arms.map(a => ({ value: a, label: armName(a) }))} />
      </div>
      {error ? <Empty compact>Not measured for this selection.</Empty> : !data ? <Skeleton className="h-[280px]" /> : (
        <div className="grid gap-6 xl:grid-cols-2">
          <div>
            <div className="mb-2 text-[14px] font-semibold text-ink">Capacity</div>
            <TimeChart xMode="elapsed" data={tel} unit="Mbps" series={[
              { key: 'dl_mbps', name: 'Delivered', color: '#34c759', width: 1.4, area: true },
              { key: 'true_dl_mbps', name: 'Line rate (emulated)', color: '#1d1d1f', width: 2.4 },
              { key: 'shaper_mbps', name: 'Shaper', color: '#0071e3' }]} />
          </div>
          <div>
            <div className="mb-2 text-[14px] font-semibold text-ink">Call delay</div>
            <TimeChart xMode="elapsed" data={call} unit="ms" refLine={{ y: 100, label: 'playout deadline' }} band={{ from: 100, color: 'rgba(255,59,48,.06)' }}
              series={[{ key: 'owd', name: 'Call one-way delay', color: '#ff375f', width: 1.2 }]} />
          </div>
        </div>
      )}
    </Card>
  );
}
