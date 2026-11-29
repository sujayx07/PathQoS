'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, FlaskConical, ListTree, ScrollText, Server } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { fmt, useLive, type LiveState } from '@/lib/api';
import { Badge } from './ui';

const LiveCtx = createContext<LiveState | null>(null);
export const useLiveCtx = () => useContext(LiveCtx)!;

const NAV = [
  { href: '/', label: 'Live console', icon: Activity },
  { href: '/policy', label: 'Policy & verification', icon: ListTree },
  { href: '/experiments', label: 'Experiments', icon: FlaskConical },
  { href: '/events', label: 'Event log', icon: ScrollText },
  { href: '/system', label: 'System & settings', icon: Server },
];

export function Shell({ children }: { children: ReactNode }) {
  const live = useLive(90);
  const path = usePathname();
  const s = live.state;
  const t = live.telemetry[live.telemetry.length - 1];
  const active = s?.intents.filter(i => i.state === 'active').length ?? 0;
  return (
    <LiveCtx.Provider value={live}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-[214px] shrink-0 flex-col border-r border-[var(--border-color)] bg-white md:flex">
          <div className="px-5 pb-4 pt-5">
            <div className="text-[17px] font-bold tracking-tight">PathQoS</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Adaptive QoS controller</div>
          </div>
          <nav className="flex flex-col gap-0.5 px-2">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href}
                className={cn('flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium',
                  path === href ? 'bg-[var(--surface-soft)] text-[var(--cobalt)]' : 'text-[var(--text-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--text-primary)]')}>
                <Icon size={15} /> {label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto border-t border-[var(--border-color)] px-5 py-4 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            Linux testbed in network namespaces. The ISP link is emulated (tbf + netem).
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-[var(--border-color)] bg-white/95 px-5 py-2.5 text-[12px] backdrop-blur">
            {live.connected
              ? <Badge tone="ok">Controller connected</Badge>
              : <Badge tone="bad">Controller offline</Badge>}
            <Item k="Arm" v={s?.arm ?? '—'} />
            <Item k="Line (emulated)" v={fmt(s?.bottleneck.dl_mbps, 0, 'Mbps')} />
            <Item k="Estimate" v={fmt(s?.estimator?.estimate_mbps, 1, 'Mbps')} />
            <Item k="Shaper" v={fmt(t?.shaper_mbps, 1, 'Mbps')} />
            <Item k="Active intents" v={String(active)} />
            <Item k="Scenario" v={live.scenario?.status === 'running' ? `${live.scenario.name} ${Math.round((live.scenario.progress ?? 0) * 100)}%` : live.scenario?.status ?? '—'} />
            {s?.verifying && <Badge tone="info">Verifying policy change</Badge>}
          </header>
          <main className="min-w-0 flex-1 p-5">{children}</main>
        </div>
      </div>
    </LiveCtx.Provider>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return <span className="text-[var(--text-secondary)]">{k} <b className="font-semibold tabular-nums text-[var(--text-primary)]">{v}</b></span>;
}
