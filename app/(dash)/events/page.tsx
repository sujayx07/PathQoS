'use client';

import { useMemo, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { Card, Dot, Empty, Offline, Skeleton, Switch, type Tone } from '@/components/ui';
import { clock, usePoll, type EventRow } from '@/lib/api';
import { cn } from '@/lib/utils';

const COMPONENTS = ['', 'controller', 'estimator', 'classifier', 'intents', 'verifier', 'watchdog', 'experiments', 'testbed', 'faults', 'settings'];

function tone(type: string): Tone {
  if (type.includes('rolled_back') || type.includes('watchdog.restored') || type.includes('rejected')) return 'warn';
  if (type.includes('committed') || type.includes('active') || type.includes('completed')) return 'good';
  if (type.startsWith('fault') || type.includes('triggered')) return 'bad';
  return 'muted';
}

/** One readable line from the detail payload, so most rows need no expanding. */
function gist(d: Record<string, unknown>): string {
  const pick = ['reason', 'trigger', 'arm', 'scenario', 'goal', 'device', 'outcome', 'rate_mbps', 'from', 'to', 'error'];
  const parts = pick.filter(k => d[k] != null && typeof d[k] !== 'object').map(k => `${k} ${String(d[k])}`);
  return parts.length ? parts.slice(0, 4).join(' · ') : JSON.stringify(d);
}

export default function Events() {
  const [component, setComponent] = useState('');
  const [type, setType] = useState('');
  const [liveOn, setLiveOn] = useState(true);
  const q = new URLSearchParams({ limit: '400' });
  if (component) q.set('component', component);
  if (type) q.set('type', type);
  const { data, error } = usePoll<EventRow[]>(`/api/events?${q}`, liveOn ? 2000 : 0);
  const [open, setOpen] = useState<number | null>(null);
  const tally = useMemo(() => {
    const t: Record<Tone, number> = { good: 0, warn: 0, bad: 0, info: 0, muted: 0 };
    for (const e of data ?? []) t[tone(e.type)]++;
    return t;
  }, [data]);

  return (
    <div className="space-y-4">
      <Offline error={error} />
      <Card title="Append-only event log" subtitle="Stored in SQLite. Click a row to see its full detail."
        right={<Switch checked={liveOn} onChange={setLiveOn} label={liveOn ? 'Live' : 'Paused'} />}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {COMPONENTS.map(c => (
              <button key={c} type="button" onClick={() => setComponent(c)} aria-pressed={component === c}
                className={cn('press shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium capitalize',
                  component === c ? 'bg-ink text-white' : 'bg-fill text-ink2 hover:text-ink')}>
                {c || 'All'}
              </button>
            ))}
          </div>
          <label className="relative block lg:w-72">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink3" />
            <input placeholder="Exact type, e.g. policy.rolled_back" aria-label="Filter by exact event type"
              className="field w-full !rounded-full !pl-8 !pr-8" value={type} onChange={e => setType(e.target.value)} />
            {type && (
              <button type="button" aria-label="Clear type filter" onClick={() => setType('')}
                className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ink3 hover:bg-fill hover:text-ink"><X size={13} /></button>
            )}
          </label>
        </div>

        {data && data.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-4 text-[13px] text-ink2">
            <span><b className="num text-ink">{data.length}</b> events</span>
            {(['good', 'warn', 'bad'] as const).map(t => tally[t] > 0 && (
              <span key={t} className="flex items-center gap-1.5"><Dot tone={t} /><b className="num text-ink">{tally[t]}</b>{t === 'good' ? 'success' : t === 'warn' ? 'rolled back or rejected' : 'fault'}</span>
            ))}
          </div>
        )}

        <div className="mt-3">
          {!data ? <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
            : !data.length ? <Empty compact>No events match.</Empty> : (
              <div className="overflow-hidden rounded-[16px] bg-white/55">
                {data.map((e, i) => {
                  const isOpen = open === e.id;
                  const t = tone(e.type);
                  return (
                    <div key={e.id} className={cn(i > 0 && 'border-t border-hair')}>
                      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : e.id)}
                        className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] transition-colors hover:bg-white/80', isOpen && 'bg-white/80')}>
                        <ChevronRight size={14} className={cn('chev shrink-0 text-ink3', isOpen && 'rotate-90')} />
                        <span className="num hidden w-[58px] shrink-0 font-mono text-[12px] text-ink3 sm:block">#{e.id}</span>
                        <span className="num w-[74px] shrink-0 font-mono text-[13px] text-ink2">{clock(e.ts)}</span>
                        <Dot tone={t} />
                        <span className={cn('w-[220px] shrink-0 truncate font-medium', t === 'bad' ? 'text-bad' : t === 'warn' ? 'text-warn' : 'text-ink')}>{e.type}</span>
                        <span className="hidden w-[104px] shrink-0 capitalize text-ink2 md:block">{e.component}</span>
                        <span className="hidden w-[124px] shrink-0 truncate font-mono text-[12px] text-ink3 lg:block">{e.intent_id ?? ''}{e.policy_id ? ` ${e.policy_id}` : ''}</span>
                        <span className="min-w-0 flex-1 truncate text-[13px] text-ink3">{gist(e.detail)}</span>
                      </button>
                      {isOpen && (
                        <pre className="page-in scroll-thin mx-4 mb-3 max-h-80 overflow-auto rounded-[12px] bg-[rgba(28,28,30,.92)] p-3.5 font-mono text-[12.5px] leading-relaxed text-white/85">
                          {JSON.stringify(e.detail, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
        </div>
      </Card>
    </div>
  );
}
