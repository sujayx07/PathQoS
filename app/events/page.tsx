'use client';

import { useState } from 'react';
import { Badge, Card, Empty, Offline } from '@/components/ui';
import { clock, usePoll, type EventRow } from '@/lib/api';

const COMPONENTS = ['', 'controller', 'estimator', 'classifier', 'intents', 'verifier', 'watchdog', 'experiments', 'testbed', 'faults', 'settings'];

function tone(type: string) {
  if (type.includes('rolled_back') || type.includes('watchdog.restored') || type.includes('rejected')) return 'warn' as const;
  if (type.includes('committed') || type.includes('active') || type.includes('completed')) return 'ok' as const;
  if (type.startsWith('fault') || type.includes('triggered')) return 'bad' as const;
  return 'muted' as const;
}

export default function Events() {
  const [component, setComponent] = useState('');
  const [type, setType] = useState('');
  const q = new URLSearchParams({ limit: '400' });
  if (component) q.set('component', component);
  if (type) q.set('type', type);
  const { data, error } = usePoll<EventRow[]>(`/api/events?${q}`, 2000);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="space-y-4">
      <Offline error={error} />
      <Card title="Append-only event log (SQLite)" right={
        <div className="flex gap-2 text-[12px]">
          <select className="rounded-md border border-[var(--border-color)] bg-white px-2 py-1" value={component} onChange={e => setComponent(e.target.value)}>
            {COMPONENTS.map(c => <option key={c} value={c}>{c || 'all components'}</option>)}
          </select>
          <input placeholder="exact type, e.g. policy.rolled_back" className="w-56 rounded-md border border-[var(--border-color)] px-2 py-1" value={type} onChange={e => setType(e.target.value)} />
        </div>}>
        {!data?.length ? <Empty>No events match.</Empty> : (
          <table className="w-full text-[12px]">
            <thead><tr className="border-b border-[var(--border-color)] text-left text-[11px] text-[var(--text-secondary)]">
              <th className="py-1.5 font-medium">#</th><th className="font-medium">Time</th><th className="font-medium">Type</th><th className="font-medium">Component</th><th className="font-medium">Intent / policy</th><th className="font-medium">Detail</th></tr></thead>
            <tbody>
              {data.map(e => (
                <tr key={e.id} className="cursor-pointer border-b border-[var(--surface-soft)] align-top hover:bg-[var(--canvas)]" onClick={() => setOpen(open === e.id ? null : e.id)}>
                  <td className="py-1.5 pr-2 font-mono text-[11px] text-[var(--text-secondary)]">{e.id}</td>
                  <td className="pr-2 font-mono text-[11px]">{clock(e.ts)}</td>
                  <td className="pr-2"><Badge tone={tone(e.type)}>{e.type}</Badge></td>
                  <td className="pr-2">{e.component}</td>
                  <td className="pr-2 font-mono text-[11px]">{e.intent_id ?? ''}{e.policy_id ? ` ${e.policy_id}` : ''}</td>
                  <td className="font-mono text-[11px] text-[var(--text-secondary)]">
                    <div className={open === e.id ? 'whitespace-pre-wrap break-all' : 'max-w-[560px] truncate'}>{open === e.id ? JSON.stringify(e.detail, null, 2) : JSON.stringify(e.detail)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
