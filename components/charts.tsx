'use client';

import { useId, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cn } from '@/lib/utils';

export type Series = { key: string; name: string; color: string; dash?: string; width?: number; area?: boolean };

type TipProps = { active?: boolean; label?: number | string; payload?: { dataKey?: string | number; value?: unknown; color?: string; name?: string }[] };

const fmtX = (v: number, mode: 'ago' | 'elapsed') =>
  mode === 'ago' ? (Math.abs(v) < 0.5 ? 'now' : `${Math.round(v)}s`) : `${Math.round(v)}s`;

export function TimeChart({ data, series, unit, height = 250, refLine, band, xKey = 'x', yDomain, log, xMode = 'ago', className }: {
  data: Record<string, number | boolean | null>[]; series: Series[]; unit: string; height?: number;
  refLine?: { y: number; label: string }; band?: { from: number; to?: number; color: string };
  xKey?: string; yDomain?: [number | string, number | string]; log?: boolean; xMode?: 'ago' | 'elapsed'; className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setHidden(h => {
    const n = new Set(h);
    if (n.has(k)) n.delete(k); else if (n.size < series.length - 1) n.add(k);
    return n;
  });

  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {series.map(s => {
          const off = hidden.has(s.key);
          return (
            <button key={s.key} type="button" aria-pressed={!off} onClick={() => toggle(s.key)}
              className={cn('press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium',
                off ? 'bg-transparent text-ink3 line-through decoration-ink3/50' : 'bg-white/70 text-ink shadow-[0_0_0_0.5px_rgba(0,0,0,.06)] hover:bg-white')}>
              <svg width="14" height="6" aria-hidden><line x1="1" y1="3" x2="13" y2="3" stroke={off ? '#c7c7cc' : s.color} strokeWidth={2.4} strokeLinecap="round" strokeDasharray={s.dash ? '3 3' : undefined} /></svg>
              {s.name}
            </button>
          );
        })}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -6 }}>
          <defs>
            {series.filter(s => s.area).map(s => (
              <linearGradient key={s.key} id={`g${uid}${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke="rgba(60,60,67,.08)" vertical={false} strokeDasharray="2 4" />
          <XAxis dataKey={xKey} type="number" domain={['dataMin', 'dataMax']} allowDecimals={false} tickLine={false} axisLine={false}
            tickFormatter={(v) => fmtX(Number(v), xMode)} tick={{ fontSize: 12, fill: '#8e8e93' }} tickMargin={8} minTickGap={28} />
          <YAxis tick={{ fontSize: 12, fill: '#8e8e93' }} tickLine={false} axisLine={false} width={46}
            tickFormatter={(v) => `${v}`} domain={yDomain ?? [0, 'auto']} scale={log ? 'log' : 'auto'} allowDataOverflow={!!log} />
          {band && <ReferenceArea y1={band.from} y2={band.to} fill={band.color} fillOpacity={1} ifOverflow="hidden" />}
          {refLine && <ReferenceLine y={refLine.y} stroke="#ff3b30" strokeDasharray="4 4" strokeOpacity={0.7}
            label={{ value: refLine.label, fontSize: 12, fill: '#d70015', position: 'insideTopRight' }} />}
          <Tooltip cursor={{ stroke: 'rgba(60,60,67,.25)', strokeWidth: 1 }} isAnimationActive={false}
            content={(p: unknown) => <ChartTip {...(p as TipProps)} unit={unit} xMode={xMode} series={series} />} />
          {series.filter(s => !hidden.has(s.key)).map(s => s.area ? (
            <Area key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={s.width ?? 1.8} fill={`url(#g${uid}${s.key})`}
              type="monotone" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} isAnimationActive={false} connectNulls={false} />
          ) : (
            <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dash}
              type="monotone" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} isAnimationActive={false} connectNulls={false} />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartTip({ active, payload, label, unit, xMode, series }: TipProps & { unit: string; xMode: 'ago' | 'elapsed'; series: Series[] }) {
  if (!active || !payload?.length) return null;
  const x = Number(label);
  return (
    <div className="glass-strong min-w-[200px] rounded-2xl px-3.5 py-2.5 text-[13px]">
      <div className="mb-1.5 font-medium text-ink2">{xMode === 'ago' ? (Math.abs(x) < 0.5 ? 'Now' : `${Math.abs(x).toFixed(1)} s ago`) : `t = ${x.toFixed(1)} s`}</div>
      {payload.map(p => {
        const s = series.find(s => s.key === p.dataKey);
        return (
          <div key={String(p.dataKey)} className="flex items-center justify-between gap-4 py-0.5">
            <span className="flex items-center gap-2 text-ink2"><span className="h-2 w-2 rounded-full" style={{ background: s?.color ?? p.color }} />{p.name}</span>
            <span className="num font-semibold text-ink">{typeof p.value === 'number' ? `${p.value.toFixed(1)} ${unit}` : '—'}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Horizontal comparison bars, one per arm. */
export function CompareBars({ rows, better, unit }: {
  rows: { key: string; label: string; color: string; value: number | null; note?: string; highlight?: boolean }[];
  better: 'low' | 'high'; unit: string;
}) {
  const vals = rows.map(r => r.value).filter((v): v is number => v != null);
  const max = Math.max(...vals, 0) || 1;
  const best = vals.length ? (better === 'low' ? Math.min(...vals) : Math.max(...vals)) : null;
  return (
    <div className="space-y-2">
      {rows.map(r => {
        const isBest = r.value != null && r.value === best && vals.length > 1;
        return (
          <div key={r.key} className="grid grid-cols-[112px_1fr_auto] items-center gap-3 text-[13px]">
            <span className={cn('truncate', r.highlight ? 'font-semibold text-ink' : 'text-ink2')}>{r.label}</span>
            <div className="h-[10px] overflow-hidden rounded-full bg-fill2">
              {r.value != null && (
                <div className="h-full rounded-full transition-[width] duration-700 ease-[cubic-bezier(.2,.8,.2,1)]"
                  style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: r.color, opacity: r.highlight || isBest ? 1 : 0.55 }} />
              )}
            </div>
            <span className={cn('num w-[104px] text-right', isBest ? 'font-semibold text-good' : 'text-ink')}>
              {r.value == null ? <span className="text-ink3">{r.note ?? 'not measured'}</span> : <>{fmtVal(r.value)} <span className="text-ink3">{unit}</span></>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function fmtVal(v: number) {
  const a = Math.abs(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
}
