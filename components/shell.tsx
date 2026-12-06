'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, FlaskConical, Home, ListTree, ScrollText, Server } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { API, fmt, useLive, type LiveState } from '@/lib/api';
import { armName } from '@/lib/labels';
import { InstallButton } from '@/components/install';

const LiveCtx = createContext<LiveState | null>(null);
export const useLiveCtx = () => useContext(LiveCtx)!;

const NAV = [
  { href: '/dashboard', label: 'Live console', short: 'Live', icon: Activity, color: '#34c759', blurb: 'What the network is doing right now, and the controls to test it.' },
  { href: '/policy', label: 'Policy & verification', short: 'Policy', icon: ListTree, color: '#0a84ff', blurb: 'The shaper plan in force, how each change is checked, and the commands behind it.' },
  { href: '/experiments', label: 'Experiments', short: 'Results', icon: FlaskConical, color: '#ff9f0a', blurb: 'Recorded batch runs comparing the five control modes side by side.' },
  { href: '/events', label: 'Event log', short: 'Events', icon: ScrollText, color: '#8e8e93', blurb: 'Every decision the controller made, newest first.' },
  { href: '/system', label: 'System & settings', short: 'System', icon: Server, color: '#5e5ce6', blurb: 'Host health, the emulated testbed and the tunable parameters.' },
];

export function Shell({ children }: { children: ReactNode }) {
  const live = useLive(90);
  const path = usePathname();
  const page = NAV.find(n => n.href === path) ?? NAV[0];
  return (
    <LiveCtx.Provider value={live}>
      <div className="ambient" aria-hidden />
      <div className="flex min-h-screen">
        <Dock path={path} connected={live.connected} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="relative z-30 px-3 pt-3 md:sticky md:top-0 md:pl-0">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-4 top-0 hidden bg-[rgba(242,242,245,.6)] backdrop-blur-xl [mask-image:linear-gradient(to_bottom,#000_70%,transparent)] md:block" />
            <div className="relative flex items-start justify-between gap-4 px-2 pt-1 sm:px-3">
              <div className="min-w-0 pt-0.5">
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-ink3">
                  <Link href="/" className="hover:text-ink">PathQoS</Link><span>/</span><span>Console</span>
                </div>
                <h1 className="display truncate text-[30px] font-bold leading-tight tracking-[-0.025em] text-ink">{page.label}</h1>
                <p className="hidden text-[14px] text-ink2 lg:block">{page.blurb}</p>
              </div>
              <Island live={live} />
            </div>
          </header>
          <main key={path} className="page-in min-w-0 flex-1 px-3 pb-28 pt-4 md:pb-10 md:pl-0">{children}</main>
        </div>
      </div>
      <TabBar path={path} />
    </LiveCtx.Provider>
  );
}

/** macOS-style dock: icons magnify toward the cursor, a dot marks the open page. */
function Dock({ path, connected }: { path: string; connected: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const [mouseY, setMouseY] = useState<number | null>(null);
  const [focus, setFocus] = useState(-1);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  // Rest centres (12px padding, 46px icons, 8px gap): stable, so magnifying never shifts the targets under the cursor.
  const centers = NAV.map((_, i) => 12 + i * 54 + 23);
  const move = (y: number) => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => setMouseY(y));
  };
  // The hovered icon comes from the cursor position, not enter/leave events, so resizing icons never flicker the label.
  const hovered = mouseY == null ? -1 : centers.reduce((best, c, i) => (Math.abs(c - mouseY) < Math.abs(centers[best] - mouseY) ? i : best), 0);
  const scale = (i: number) => {
    if (mouseY == null) return 1;
    const d = Math.min(Math.abs(mouseY - centers[i]) / 130, 1);
    return 1 + 0.32 * Math.cos((d * Math.PI) / 2) ** 2;
  };
  const ease = 'cubic-bezier(.22,1,.36,1)';
  return (
    <aside className="sticky top-0 z-40 hidden h-screen w-[96px] shrink-0 flex-col items-center py-4 md:flex">
      <Link href="/" aria-label="PathQoS home" className="press"><Logo /></Link>
      <div className="flex flex-1 items-center">
        <div ref={ref} className="glass relative flex flex-col items-center gap-2 rounded-[26px] px-2.5 py-3"
          onMouseMove={e => move(e.clientY - (ref.current?.getBoundingClientRect().top ?? 0))}
          onMouseLeave={() => { cancelAnimationFrame(raf.current); setMouseY(null); }}>
          {NAV.map(({ href, label, icon: Icon, color }, i) => {
            const on = path === href;
            const s = scale(i);
            const show = hovered === i || focus === i;
            return (
              <Link key={href} href={href} data-dock-item aria-label={label} aria-current={on ? 'page' : undefined}
                onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setFocus(i); }} onBlur={() => setFocus(-1)}
                onClick={e => { setFocus(-1); e.currentTarget.blur(); }}
                className="relative flex items-center justify-center"
                style={{ width: 46 * s, height: 46 * s, transition: `width .32s ${ease}, height .32s ${ease}` }}>
                <span className="flex h-full w-full items-center justify-center rounded-[28%] text-white active:brightness-90"
                  style={{
                    background: `linear-gradient(160deg, ${color}, ${color}c4)`,
                    boxShadow: `inset 0 1px 0 rgba(255,255,255,.35), inset 0 -2px 6px rgba(0,0,0,.12), 0 ${4 * s}px ${12 * s}px -4px ${color}99`,
                    transition: `box-shadow .32s ${ease}`,
                  }}>
                  <Icon size={20} strokeWidth={2.1} style={{ transform: `scale(${s})`, transition: `transform .32s ${ease}` }} />
                </span>
                <span aria-hidden className={cn('absolute -left-2.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-ink transition-opacity duration-300', on ? 'opacity-80' : 'opacity-0')} />
                <span role="tooltip"
                  className="pointer-events-none absolute left-full top-1/2 z-50 ml-4 flex origin-left items-center whitespace-nowrap rounded-[12px] border border-white/80 bg-white/85 px-3.5 py-2 text-[14px] font-semibold text-ink shadow-[0_12px_32px_-10px_rgba(15,40,80,.35),0_1px_2px_rgba(0,0,0,.06)] backdrop-blur-2xl backdrop-saturate-150"
                  style={{
                    opacity: show ? 1 : 0,
                    transform: `translateY(-50%) translateX(${show ? 0 : -6}px) scale(${show ? 1 : 0.94})`,
                    transition: `opacity .22s ease, transform .32s ${ease}`,
                  }}>
                  <span className="mr-2 h-2 w-2 rounded-full" style={{ background: color }} />{label}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
      <InstallButton variant="dock" className="mb-4" />
      <div className="group relative flex flex-col items-center gap-2">
        <span className={cn('relative flex h-3 w-3 rounded-full', connected ? 'bg-good-dot' : 'bg-bad-dot')}>
          {connected && <span className="pulse absolute inset-0 rounded-full text-good-dot" />}
        </span>
        <span className="pointer-events-none absolute bottom-0 left-full z-50 ml-4 -translate-x-1.5 whitespace-nowrap rounded-[12px] border border-white/80 bg-white/85 px-3 py-1.5 text-[13px] font-medium text-ink opacity-0 shadow-[0_12px_32px_-10px_rgba(15,40,80,.35)] backdrop-blur-2xl transition-all duration-300 ease-[cubic-bezier(.22,1,.36,1)] group-hover:translate-x-0 group-hover:opacity-100">
          {connected ? 'Connected to' : 'Not connected to'} <span className="font-mono">{API.replace(/^https?:\/\//, '')}</span>
        </span>
      </div>
    </aside>
  );
}

/** Dynamic Island-style status in light sky-blue glass: a compact capsule that opens into the full live readout. */
function Island({ live }: { live: LiveState }) {
  const s = live.state;
  const t = live.telemetry[live.telemetry.length - 1];
  const active = s?.intents.filter(i => i.state === 'active').length ?? 0;
  const running = live.scenario?.status === 'running';
  const progress = live.scenario?.progress ?? 0;
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;
  const compactRef = useRef<HTMLDivElement>(null);
  const [compactW, setCompactW] = useState(200);
  useEffect(() => {
    const el = compactRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCompactW(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!pinned) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setPinned(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [pinned]);

  const stats: [string, string, string?][] = [
    ['Line', fmt(s?.bottleneck.dl_mbps, 0), 'Mbps'],
    ['Estimate', fmt(s?.estimator?.estimate_mbps, 1), s?.estimator ? 'Mbps' : undefined],
    ['Shaper', fmt(t?.shaper_mbps, 1), 'Mbps'],
    ['Delay', fmt(t?.probe_ms, 1), 'ms'],
    ['Leases', String(active)],
    ['Scenario', running ? `${Math.round(progress * 100)}%` : live.scenario?.status ?? '—'],
  ];
  const ease = 'cubic-bezier(.22,1,.36,1)';

  return (
    <div className="relative h-11 shrink-0" style={{ width: Math.min(compactW + 2, 360) }}>
      <button type="button" aria-expanded={open} aria-label="Live status" onClick={() => setPinned(p => !p)}
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        className="absolute right-0 top-0 overflow-hidden border border-white/80 text-left text-ink outline-none backdrop-blur-[30px] backdrop-saturate-[180%] focus-visible:ring-2 focus-visible:ring-accent"
        style={{
          width: open ? 'min(440px, calc(100vw - 24px))' : compactW + 2,
          height: open ? 214 : 44,
          borderRadius: open ? 28 : 22,
          background: open
            ? 'linear-gradient(180deg, rgba(228,243,255,.88), rgba(240,248,255,.8))'
            : 'linear-gradient(180deg, rgba(222,240,255,.74), rgba(236,247,255,.62))',
          boxShadow: open
            ? 'inset 0 1px 0 rgba(255,255,255,.95), 0 24px 60px -20px rgba(20,90,160,.35), 0 2px 6px rgba(20,90,160,.08)'
            : 'inset 0 1px 0 rgba(255,255,255,.95), 0 8px 24px -12px rgba(20,90,160,.3)',
          transition: `width .5s ${ease}, height .5s ${ease}, border-radius .5s ${ease}, background .4s ease, box-shadow .4s ease`,
        }}>
        <div ref={compactRef} className="flex h-[42px] w-max items-center gap-2.5 px-4">
          <span className="relative flex h-2.5 w-2.5">
            <span className={cn('absolute inset-0 rounded-full', live.connected ? 'bg-good-dot' : 'bg-bad-dot')} />
            {live.connected && <span className="pulse absolute inset-0 rounded-full text-good-dot" />}
          </span>
          <span className="text-[14px] font-semibold">{live.connected ? armName(s?.arm) : 'Offline'}</span>
          <span className="h-4 w-px bg-[#0a5fa8]/20" />
          <span className="num text-[14px] text-ink2"><b className="font-semibold text-ink">{fmt(t?.shaper_mbps, 1)}</b> Mbps</span>
          {running ? (
            <span className="ml-1 flex items-center gap-1.5 rounded-full bg-white/75 px-2.5 py-1 text-[12px] font-semibold text-accent">
              <svg width="14" height="14" viewBox="0 0 14 14" className="-rotate-90"><circle cx="7" cy="7" r="5.5" fill="none" stroke="rgba(0,113,227,.18)" strokeWidth="2" />
                <circle cx="7" cy="7" r="5.5" fill="none" stroke="#0071e3" strokeWidth="2" strokeDasharray={34.6} strokeDashoffset={34.6 * (1 - progress)} strokeLinecap="round" /></svg>
              {Math.round(progress * 100)}%
            </span>
          ) : s?.verifying ? (
            <span className="ml-1 rounded-full bg-white/75 px-2.5 py-1 text-[12px] font-semibold text-accent">Verifying</span>
          ) : null}
        </div>
        <div className="grid grid-cols-3 gap-x-4 gap-y-4 px-5 pb-5 pt-3"
          style={{ opacity: open ? 1 : 0, transform: open ? 'none' : 'translateY(-6px)', transition: `opacity .3s ease ${open ? '.12s' : '0s'}, transform .45s ${ease} ${open ? '.08s' : '0s'}` }}>
          {stats.map(([k, v, u]) => (
            <div key={k} className="min-w-0">
              <div className="text-[12px] font-medium text-[#3a5d7c]/75">{k}</div>
              <div className="num truncate text-[20px] font-semibold capitalize leading-tight">{v}{u && v !== '—' && <span className="ml-1 text-[12px] font-medium text-ink3">{u}</span>}</div>
            </div>
          ))}
          <div className="col-span-3 -mt-1 flex items-center justify-between border-t border-[#0a5fa8]/10 pt-2.5 text-[12px] text-ink3">
            <span>{s?.verifying ? 'Verifying a policy change' : `Controller CPU ${fmt(s?.cpu_pct, 1, '%')}`}</span>
            <span>{pinned ? 'Click or Esc to close' : 'Click to pin'}</span>
          </div>
        </div>
      </button>
    </div>
  );
}

/** iOS tab bar on phones. */
function TabBar({ path }: { path: string }) {
  return (
    <nav className="glass-strong fixed inset-x-3 bottom-3 z-40 flex justify-around rounded-[24px] px-1 py-1.5 md:hidden">
      <Link href="/" className="flex flex-1 flex-col items-center gap-0.5 rounded-[14px] py-1 text-[11px] font-medium text-ink3"><Home size={21} />Home</Link>
      {NAV.map(({ href, short, icon: Icon }) => {
        const on = path === href;
        return (
          <Link key={href} href={href} aria-current={on ? 'page' : undefined}
            className={cn('press flex flex-1 flex-col items-center gap-0.5 rounded-[14px] py-1 text-[11px] font-medium', on ? 'text-accent' : 'text-ink3')}>
            <Icon size={21} strokeWidth={on ? 2.4 : 1.9} />{short}
          </Link>
        );
      })}
    </nav>
  );
}

function Logo() {
  return (
    <span className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-ink shadow-[0_8px_20px_-8px_rgba(0,0,0,.55)]" aria-hidden>
      <svg width="22" height="22" viewBox="0 0 20 20" fill="none">
        <rect x="2" y="11" width="3.5" height="7" rx="1.75" fill="#fff" fillOpacity=".45" />
        <rect x="8.25" y="7" width="3.5" height="11" rx="1.75" fill="#fff" fillOpacity=".72" />
        <rect x="14.5" y="2" width="3.5" height="16" rx="1.75" fill="#34c759" />
      </svg>
    </span>
  );
}
