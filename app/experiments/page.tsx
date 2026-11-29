'use client';

import { useMemo, useState } from 'react';
import { TimeChart } from '@/components/charts';
import { Badge, Card, Empty, Offline } from '@/components/ui';
import { API, usePoll } from '@/lib/api';

type Cell = { median: number | null; ci95: [number, number] | null; n: number };
type ArmBlock = { n: number; seeds: number[]; recovered_runs?: number } & Record<string, Cell | number | number[]>;
type Summary = {
  generated: string;
  scenarios: Record<string, { title: string; arms: Record<string, ArmBlock> }>;
  aa: { runs: number; median_ms: number; std_ms: number; noise_band_ms: number; definition: string } | Record<string, never>;
  classifier?: { ml_macro_f1: number; ml_gated_macro_f1: number; ml_unknown_rate: number; ml_ece: number; rules_macro_f1: number;
    rules_unknown_rate: number; tau: number; dataset: { flows: number; seed: number; source: string }; model: { type: string }; note: string };
  manifest?: { arms: string[]; seeds: number[]; aa: number; wall_minutes: number; finished: string };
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
  return (
    <div className="space-y-4">
      {error && !error.startsWith('404') && <Offline error={error} />}
      <Card title="Batch experiments" right={data && <a className="text-[12px] text-[var(--cobalt)] underline" href={`${API}/api/results/report`} target="_blank" rel="noreferrer">Open report.html</a>}>
        {!data ? (
          <Empty>Not measured yet. Stop the live daemon, then run <code className="font-mono">sudo ./demo.sh all</code> inside Linux. Results appear here from <code className="font-mono">results/summary.json</code>.</Empty>
        ) : (
          <div className="text-[12px] text-[var(--text-secondary)]">
            Generated {data.generated}. Median across paired seeds, 95 % bootstrap interval in brackets.
            {data.manifest && <> Arms: {data.manifest.arms.join(', ')} · seeds {data.manifest.seeds.join(', ')} · {data.manifest.wall_minutes} min of runs.</>}
            {' '}<a className="text-[var(--cobalt)] underline" href={`${API}/api/results/runs.csv`}>Download raw runs.csv</a>
          </div>
        )}
      </Card>

      {data && Object.entries(data.scenarios).map(([sc, block]) => {
        const arms = Object.keys(block.arms);
        return (
          <Card key={sc} title={block.title}>
            <div className="overflow-auto">
              <table className="w-full text-[12px]">
                <thead><tr className="border-b border-[var(--border-color)] text-[11px] text-[var(--text-secondary)]">
                  <th className="py-1.5 text-left font-medium">Metric</th>
                  {arms.map(a => <th key={a} className={`px-2 text-right font-medium ${a === 'pathqos' ? 'text-[var(--cobalt)]' : ''}`}>{a} <span className="font-normal">n={block.arms[a].n}</span></th>)}
                </tr></thead>
                <tbody>
                  {[...(METRICS[sc] ?? []), ...COMMON].map(([key, label]) => (
                    <tr key={key} className="border-b border-[var(--surface-soft)]">
                      <td className="py-1.5">{label}</td>
                      {arms.map(a => {
                        const c = block.arms[a][key] as Cell | undefined;
                        return <td key={a} className={`px-2 text-right tabular-nums ${a === 'pathqos' ? 'bg-[#F3F6FE]' : ''}`}>
                          {!c || c.median == null ? <span className="text-[var(--text-secondary)]">{key === 'recovery_s' ? 'did not recover' : 'not measured'}</span>
                            : <>{c.median}{c.ci95 && <div className="text-[10px] text-[var(--text-secondary)]">[{c.ci95[0]}, {c.ci95[1]}]</div>}</>}
                        </td>;
                      })}
                    </tr>
                  ))}
                  {sc === 's2_wan_drop' && (
                    <tr><td className="py-1.5">Runs that recovered during the download</td>
                      {arms.map(a => <td key={a} className="px-2 text-right">{block.arms[a].recovered_runs as number} / {block.arms[a].n}</td>)}</tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}

      {data && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="Classifier: ML vs rules (offline, held-out synthetic flows)">
            {!data.classifier ? <Empty>Run <code className="font-mono">make train</code>.</Empty> : (
              <div className="text-[12px]">
                <table className="w-full"><thead><tr className="border-b border-[var(--border-color)] text-[11px] text-[var(--text-secondary)]"><th className="py-1 text-left font-medium">Measure</th><th className="text-right font-medium">Rules</th><th className="text-right font-medium">ML</th></tr></thead>
                  <tbody>
                    <tr className="border-b border-[var(--surface-soft)]"><td className="py-1">Macro-F1</td><td className="text-right">{data.classifier.rules_macro_f1.toFixed(3)}</td><td className="text-right">{data.classifier.ml_macro_f1.toFixed(3)}</td></tr>
                    <tr className="border-b border-[var(--surface-soft)]"><td className="py-1">Macro-F1 with abstention</td><td className="text-right">—</td><td className="text-right">{data.classifier.ml_gated_macro_f1.toFixed(3)}</td></tr>
                    <tr className="border-b border-[var(--surface-soft)]"><td className="py-1">Unknown rate</td><td className="text-right">{(data.classifier.rules_unknown_rate * 100).toFixed(1)} %</td><td className="text-right">{(data.classifier.ml_unknown_rate * 100).toFixed(1)} % (τ = {data.classifier.tau})</td></tr>
                    <tr><td className="py-1">Calibration error (ECE)</td><td className="text-right">n/a</td><td className="text-right">{data.classifier.ml_ece.toFixed(3)}</td></tr>
                  </tbody></table>
                <p className="mt-2 text-[11px] text-[var(--text-secondary)]">{data.classifier.dataset.flows} flows, seed {data.classifier.dataset.seed}. {data.classifier.model.type}. {data.classifier.note}</p>
              </div>
            )}
          </Card>
          <Card title="A/A noise band">
            {'runs' in data.aa ? (
              <div className="text-[12px]">
                <p>{data.aa.runs} identical runs: call p95 median <b>{data.aa.median_ms} ms</b>, standard deviation {data.aa.std_ms} ms.</p>
                <p className="mt-1">Noise band <b>{data.aa.noise_band_ms} ms</b>. Differences smaller than this are not claimed.</p>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{data.aa.definition}</p>
              </div>
            ) : <Empty>No A/A runs.</Empty>}
          </Card>
        </div>
      )}

      {data && <Replay sel={replay} setSel={setReplay} arms={data.manifest?.arms ?? []} />}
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
    <Card title="Recorded experiment replay" right={<Badge tone="info">recorded, not live</Badge>}>
      <div className="mb-3 flex flex-wrap gap-2 text-[12px]">
        <select className="rounded-md border border-[var(--border-color)] bg-white px-2 py-1.5" value={sel.scenario} onChange={e => setSel({ ...sel, scenario: e.target.value })}>
          {Object.keys(METRICS).map(s => <option key={s}>{s}</option>)}
        </select>
        <select className="rounded-md border border-[var(--border-color)] bg-white px-2 py-1.5" value={sel.arm} onChange={e => setSel({ ...sel, arm: e.target.value })}>
          {arms.map(a => <option key={a}>{a}</option>)}
        </select>
        <span className="self-center text-[var(--text-secondary)]">seed 1</span>
      </div>
      {error ? <Empty>Not measured for this selection.</Empty> : (
        <div className="grid gap-4 xl:grid-cols-2">
          <TimeChart data={tel} unit="Mbps" series={[
            { key: 'true_dl_mbps', name: 'line rate (emulated)', color: '#17233B', width: 2.2 },
            { key: 'shaper_mbps', name: 'shaper', color: '#315CE8' }, { key: 'dl_mbps', name: 'delivered', color: '#0F9D8A', width: 1.2 }]} />
          <TimeChart data={call} unit="ms" refLine={{ y: 100, label: 'playout deadline' }}
            series={[{ key: 'owd', name: 'call one-way delay', color: '#D94F45', width: 1 }]} />
        </div>
      )}
    </Card>
  );
}
