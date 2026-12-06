'use client';

import { Fragment, useState } from 'react';
import {
  ArrowDown, ArrowUp, Ban, Boxes, Check, Cloud, Copy, Download, EyeOff, Film, Gamepad2, Gauge, House, Laptop, Layers, Monitor,
  Network, RadioTower, Router, Send, ShieldCheck, Tv, Video,
} from 'lucide-react';
import { Badge, Card, Disclosure, Skeleton } from './ui';
import { ViewIntro } from './tabs';
import { cn } from '@/lib/utils';

type Queue = { kind: string; bytes: number; packets: number; drops: number; backlog: number; overlimits: number };
export type Topo = {
  links: { a: string; b: string }[]; devices: Record<string, { ipv4: string; ipv6: string }>;
  bottleneck: { dl_mbps: number; ul_mbps: number }; emulated: boolean;
  addresses?: Record<string, string[]>; router?: { dl?: Queue; ul?: Queue };
};

type Icon = typeof Laptop;

/** Roles match the traffic each device plays in the bundled scenarios. */
const DEVICE: Record<string, { name: string; icon: Icon; color: string; role: string; roleIcon: Icon }> = {
  laptop: { name: 'Laptop', icon: Laptop, color: '#0a84ff', role: 'Video calls', roleIcon: Video },
  'tv-1': { name: 'TV 1', icon: Tv, color: '#30b0c7', role: 'Streaming', roleIcon: Film },
  'tv-2': { name: 'TV 2', icon: Tv, color: '#30b0c7', role: 'Streaming', roleIcon: Film },
  'tv-3': { name: 'TV 3', icon: Tv, color: '#30b0c7', role: 'Streaming', roleIcon: Film },
  console: { name: 'Game console', icon: Gamepad2, color: '#ff375f', role: 'Online gaming', roleIcon: Gamepad2 },
  desktop: { name: 'Desktop', icon: Monitor, color: '#a2845e', role: 'Big downloads', roleIcon: Download },
};

const NS: Record<string, { name: string; icon: Icon; color: string }> = {
  'pq-client': { name: 'Home network', icon: House, color: '#0a84ff' },
  'pq-router': { name: 'PathQoS router', icon: Router, color: '#1d1d1f' },
  'pq-isp': { name: 'ISP line', icon: RadioTower, color: '#ff9f0a' },
  'pq-server': { name: 'Internet', icon: Cloud, color: '#30b0c7' },
};

export function TestbedView({ topo }: { topo: Topo | null }) {
  return (
    <>
      <ViewIntro title="Testbed" text="A small home network built inside this computer. Traffic flows between the home devices and a test internet through PathQoS and an emulated ISP line." />

      <Card title="How the network is wired" subtitle="Download traffic flows right to left, from the internet to your home."
        right={topo && <Badge tone="info" dot>emulated</Badge>}>
        {!topo ? <Skeleton className="h-48" /> : <Topology topo={topo} />}
      </Card>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card title="Home devices" subtitle="Each device plays one kind of traffic in the scenarios."
          right={topo && <Badge>{Object.keys(topo.devices).length} devices</Badge>}>
          {!topo ? <Skeleton className="h-40" /> : (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {Object.entries(topo.devices).map(([id, a]) => <DeviceCard key={id} id={id} ipv4={a.ipv4} ipv6={a.ipv6} />)}
            </div>
          )}
        </Card>
        <Card title="Router traffic" subtitle="Totals since the testbed was built.">
          {!topo?.router ? <Skeleton className="h-40" /> : (
            <div className="space-y-3">
              {topo.router.dl && <QueueCard dir="dl" q={topo.router.dl} />}
              {topo.router.ul && <QueueCard dir="ul" q={topo.router.ul} />}
            </div>
          )}
        </Card>
      </div>

      {topo?.addresses && <Addresses topo={topo} />}
    </>
  );
}

function Topology({ topo }: { topo: Topo }) {
  const deviceCount = Object.keys(topo.devices).length;
  const nodes = [
    { ns: 'pq-client', title: 'Home network', detail: `${deviceCount} devices`, badge: null },
    { ns: 'pq-router', title: 'PathQoS router', detail: 'Shapes and prioritises traffic', badge: { icon: ShieldCheck, text: 'Controlled by PathQoS', tone: 'good' as const } },
    { ns: 'pq-isp', title: 'ISP line', detail: `${topo.bottleneck.dl_mbps} Mbps down · ${topo.bottleneck.ul_mbps} Mbps up`, badge: { icon: EyeOff, text: 'Hidden queue', tone: 'warn' as const } },
    { ns: 'pq-server', title: 'Internet', detail: 'Test server and CDN', badge: null },
  ];
  const links = ['Home LAN', 'Uplink', 'Peering'];
  return (
    <div>
      <div className="grid grid-cols-1 gap-1 md:grid-cols-[1fr_84px_1fr_84px_1fr_84px_1fr] md:gap-0">
        {nodes.map((n, i) => {
          const meta = NS[n.ns];
          const dark = n.ns === 'pq-router';
          return (
            <Fragment key={n.ns}>
              <div className={cn('lift relative flex items-center gap-4 rounded-[20px] p-4 md:flex-col md:gap-3 md:px-4 md:py-6 md:text-center',
                dark ? 'bg-[#1d1d1f] text-white shadow-[0_16px_36px_-16px_rgba(0,0,0,.6)]' : 'bg-white/70')}>
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[18px] text-white shadow-[0_8px_18px_-8px_rgba(0,0,0,.45)]"
                  style={{ background: dark ? 'linear-gradient(145deg,#3a3a3c,#1c1c1e)' : `linear-gradient(145deg, ${meta.color}, ${meta.color}cc)` }}>
                  <meta.icon size={26} className={dark ? 'text-good-dot' : ''} strokeWidth={1.9} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[16px] font-semibold">{n.title}</span>
                  <span className={cn('block text-[14px]', dark ? 'text-white/70' : 'text-ink2')}>{n.detail}</span>
                  <span className={cn('mt-1 block font-mono text-[12px]', dark ? 'text-white/40' : 'text-ink3')}>{n.ns}</span>
                </span>
                {n.badge && (
                  <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold md:mt-1',
                    n.badge.tone === 'good' ? (dark ? 'bg-[rgba(52,199,89,.18)] text-good-dot' : 'bg-good-soft text-good') : 'bg-warn-soft text-warn')}>
                    <n.badge.icon size={12} />{n.badge.text}
                  </span>
                )}
              </div>
              {i < nodes.length - 1 && (
                <div className="flex items-center justify-center py-1 md:flex-col md:py-0" aria-hidden>
                  <span className="hidden text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3 md:mb-1.5 md:block">{links[i]}</span>
                  <div className="relative h-6 w-[3px] rounded-full bg-[rgba(60,60,67,.14)] md:h-[3px] md:w-full">
                    {[0, 1].map(k => (
                      <span key={k} className="packet absolute top-1/2 hidden h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_10px_rgba(0,113,227,.8)] md:block"
                        style={{ animationDelay: `${i * 0.6 + k * 1.4}s`, animationDirection: 'reverse' }} />
                    ))}
                  </div>
                  <ArrowDown size={14} className="ml-2 text-ink3 md:hidden" />
                </div>
              )}
            </Fragment>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 rounded-[14px] bg-white/50 px-4 py-3 text-[13px] text-ink2">
        <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-accent shadow-[0_0_8px_rgba(0,113,227,.7)]" />Moving dots are download traffic</span>
        <span className="flex items-center gap-2"><ShieldCheck size={14} className="text-good" />PathQoS manages the queue at the router</span>
        <span className="flex items-center gap-2"><EyeOff size={14} className="text-warn" />It can&apos;t see the ISP&apos;s queue, so it infers congestion from delay and delivered rate</span>
      </div>
    </div>
  );
}

function DeviceCard({ id, ipv4, ipv6 }: { id: string; ipv4: string; ipv6: string }) {
  const d = DEVICE[id] ?? { name: id, icon: Laptop, color: '#8e8e93', role: 'Device', roleIcon: Network };
  return (
    <div className="lift group rounded-[18px] bg-white/70 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_6px_14px_-6px_rgba(0,0,0,.35)]"
          style={{ background: `linear-gradient(145deg, ${d.color}, ${d.color}cc)` }}>
          <d.icon size={21} strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold text-ink">{d.name}</div>
          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold"
            style={{ background: `${d.color}1f`, color: d.color === '#30b0c7' ? '#1b7f91' : d.color }}>
            <d.roleIcon size={11} />{d.role}
          </span>
        </div>
      </div>
      <div className="mt-3 space-y-1">
        <Address label="IPv4" value={ipv4} />
        <Address label="IPv6" value={ipv6} />
      </div>
    </div>
  );
}

function Address({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* clipboard blocked */ }
  };
  return (
    <button type="button" onClick={copy} title={`Copy ${value}`}
      className="press flex w-full items-center gap-2 rounded-[10px] bg-fill2 px-2.5 py-1.5 text-left hover:bg-fill">
      <span className="w-8 text-[11px] font-semibold text-ink3">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{value}</span>
      {copied ? <Check size={13} className="shrink-0 text-good" strokeWidth={3} /> : <Copy size={13} className="shrink-0 text-ink3 opacity-0 transition-opacity group-hover:opacity-100" />}
    </button>
  );
}

function QueueCard({ dir, q }: { dir: 'dl' | 'ul'; q: Queue }) {
  const dl = dir === 'dl';
  const stats = [
    { icon: Send, label: 'Data sent', value: bytes(q.bytes) },
    { icon: Boxes, label: 'Packets', value: compact(q.packets) },
    { icon: Ban, label: 'Dropped', value: compact(q.drops), warn: q.drops > 0 },
    { icon: Layers, label: 'Waiting now', value: bytes(q.backlog) },
  ];
  return (
    <div className="rounded-[18px] bg-white/70 p-4">
      <div className="flex items-center gap-3">
        <span className={cn('flex h-9 w-9 items-center justify-center rounded-full text-white', dl ? 'bg-accent' : 'bg-good-dot')}>
          {dl ? <ArrowDown size={18} strokeWidth={2.4} /> : <ArrowUp size={18} strokeWidth={2.4} />}
        </span>
        <div className="flex-1">
          <div className="text-[16px] font-semibold text-ink">{dl ? 'Download' : 'Upload'}</div>
          <div className="text-[13px] text-ink3">{dl ? 'toward the home devices' : 'toward the internet'}</div>
        </div>
        <span className="rounded-full bg-fill px-2.5 py-1 font-mono text-[12px] font-medium uppercase text-ink2">{q.kind}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {stats.map(s => (
          <div key={s.label} className="flex items-center gap-2.5 rounded-[12px] bg-fill2 px-3 py-2.5">
            <s.icon size={15} className={s.warn ? 'text-warn' : 'text-ink3'} />
            <div className="min-w-0">
              <div className={cn('num text-[17px] font-semibold leading-tight', s.warn ? 'text-warn' : 'text-ink')}>{s.value}</div>
              <div className="text-[12px] text-ink3">{s.label}</div>
            </div>
          </div>
        ))}
      </div>
      {q.overlimits > 0 && (
        <div className="mt-2 flex items-center gap-2 text-[13px] text-ink2">
          <Gauge size={13} className="text-ink3" />Held back by the shaper <b className="num text-ink">{compact(q.overlimits)}</b> times
        </div>
      )}
    </div>
  );
}

function Addresses({ topo }: { topo: Topo }) {
  const byNs: Record<string, [string, string[]][]> = {};
  for (const [key, addrs] of Object.entries(topo.addresses ?? {})) {
    const [ns, iface] = key.split(':');
    (byNs[ns] ??= []).push([iface, addrs]);
  }
  const order = Object.keys(NS).filter(ns => byNs[ns]);
  return (
    <Card>
      <Disclosure summary={`Network addresses · ${Object.keys(topo.addresses ?? {}).length} interfaces on ${order.length} networks`}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {order.map(ns => {
            const meta = NS[ns];
            return (
              <div key={ns} className="rounded-[16px] bg-white/70 p-4">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-[10px] text-white" style={{ background: meta.color }}><meta.icon size={16} /></span>
                  <div>
                    <div className="text-[14px] font-semibold text-ink">{meta.name}</div>
                    <div className="font-mono text-[12px] text-ink3">{ns}</div>
                  </div>
                </div>
                <div className="space-y-2">
                  {byNs[ns].map(([iface, addrs]) => {
                    const peer = topo.links.find(l => l.a === `${ns}:${iface}` || l.b === `${ns}:${iface}`);
                    const other = peer ? (peer.a === `${ns}:${iface}` ? peer.b : peer.a) : null;
                    return (
                      <div key={iface} className="rounded-[10px] bg-fill2 px-3 py-2">
                        <div className="flex items-center justify-between text-[13px]">
                          <span className="font-mono font-semibold text-ink">{iface}</span>
                          {other && <span className="text-[12px] text-ink3">to {NS[other.split(':')[0]]?.name ?? other}</span>}
                        </div>
                        {addrs.map(a => <div key={a} className="font-mono text-[12px] text-ink2">{a}</div>)}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Disclosure>
    </Card>
  );
}

const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const bytes = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} KB` : `${n} B`;
