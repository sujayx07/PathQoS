'use client';

import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Series = { key: string; name: string; color: string; dash?: string; width?: number };

export function TimeChart({ data, series, unit, height = 230, refLine, xKey = 'x', yDomain, log }: {
  data: Record<string, number | boolean | null>[]; series: Series[]; unit: string; height?: number;
  refLine?: { y: number; label: string }; xKey?: string; yDomain?: [number | string, number | string]; log?: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#EEF3F9" vertical={false} />
        <XAxis dataKey={xKey} type="number" domain={['dataMin', 'dataMax']} allowDecimals={false}
          tickFormatter={(v) => `${Math.round(v)} s`} tick={{ fontSize: 11, fill: '#52627A' }} stroke="#D9E2EE" />
        <YAxis tick={{ fontSize: 11, fill: '#52627A' }} stroke="#D9E2EE" width={44}
          label={{ value: unit, angle: -90, position: 'insideLeft', fontSize: 11, fill: '#52627A', dy: 16 }}
          domain={yDomain ?? [0, 'auto']} scale={log ? 'log' : 'auto'} allowDataOverflow={!!log} />
        <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#D9E2EE' }}
          labelFormatter={(v) => `t = ${Number(v).toFixed(1)} s`}
          formatter={(v) => (typeof v === 'number' ? `${v.toFixed(1)} ${unit}` : '—')} />
        <Legend wrapperStyle={{ fontSize: 11 }} iconType="plainline" />
        {refLine && <ReferenceLine y={refLine.y} stroke="#D94F45" strokeDasharray="4 4"
          label={{ value: refLine.label, fontSize: 10, fill: '#D94F45', position: 'insideTopRight' }} />}
        {series.map(s => (
          <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={s.width ?? 1.6}
            strokeDasharray={s.dash} dot={false} isAnimationActive={false} connectNulls={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
