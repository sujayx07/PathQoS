'use client';

import Link from 'next/link';
import { ArrowRight, Gauge, ListChecks, Radar, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { fmt, useLive } from '@/lib/api';
import { InstallButton } from '@/components/install';

const CTA = 'Open live dashboard';

/* Recorded results (experiments summary, five-mode batch). */
const PROOF = [
  { v: '16×', k: 'lower call delay', d: '168 → 10.6 ms p95' },
  { v: '4.37', k: 'call quality (MOS)', d: 'up from 1.02' },
  { v: '17×', k: 'lower game lag', d: '339 → 20.3 ms p95' },
  { v: '0.07 s', k: 'to undo a bad change', d: 'self-verified rollback' },
];

export default function Landing() {
  const live = useLive(30);
  const t = live.telemetry[live.telemetry.length - 1];
  return (
    <div className="relative overflow-x-clip bg-[#fbfbfd] text-ink">
      <Nav />

      {/* Hero */}
      <section className="relative mx-auto flex min-h-[calc(100svh-64px)] max-w-[1200px] flex-col items-center px-5 pb-16 pt-14 text-center md:pt-20">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-24 -z-0 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(52,199,89,.16),rgba(0,113,227,.08)_55%,transparent)] blur-2xl" />
        <Link href="/dashboard" className="enter relative mb-7 inline-flex items-center gap-2 rounded-full border border-hair bg-white/80 py-1.5 pl-2 pr-3.5 text-[13px] font-medium text-ink2 backdrop-blur hover:text-ink">
          <span className={cn('relative flex h-2 w-2 rounded-full', live.connected ? 'bg-good-dot' : 'bg-ink3')}>
            {live.connected && <span className="pulse absolute inset-0 rounded-full text-good-dot" />}
          </span>
          {live.connected ? <>Controller live · <span className="num">{fmt(t?.probe_ms, 1)} ms</span> right now</> : 'Self-verifying QoS for home broadband'}
          <ArrowRight size={13} />
        </Link>
        <h1 className="display enter relative max-w-[920px] text-[46px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[68px] lg:text-[88px]" style={{ animationDelay: '.06s' }}>
          Calls that never freeze on busy broadband.
        </h1>
        <p className="enter relative mt-6 max-w-[560px] text-[19px] leading-snug text-ink2 sm:text-[21px]" style={{ animationDelay: '.12s' }}>
          PathQoS keeps video calls and games instant while the house downloads, and checks every change it makes.
        </p>
        <div className="enter relative mt-9 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: '.18s' }}>
          <Link href="/dashboard" className="press group inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3.5 text-[17px] font-semibold text-white shadow-[0_10px_30px_-10px_rgba(0,113,227,.7)] hover:bg-[#0077ed]">
            {CTA}<ArrowRight size={18} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
          <a href="#how" className="press rounded-full px-5 py-3.5 text-[17px] font-medium text-accent hover:bg-accent-soft">How it works</a>
        </div>
        <div className="enter relative mt-16 w-full max-w-[980px]" style={{ animationDelay: '.26s' }}>
          <DelayDemo />
        </div>
      </section>

      {/* Proof */}
      <section id="results" className="border-y border-hair bg-white">
        <div className="mx-auto grid max-w-[1200px] grid-cols-2 lg:grid-cols-4">
          {PROOF.map((p, i) => (
            <Reveal key={p.k} delay={i * 70} className={cn('px-6 py-10 sm:px-8 sm:py-14', i % 2 && 'border-l border-hair', i > 1 && 'border-t border-hair lg:border-t-0', i === 2 && 'lg:border-l')}>
              <div className="display num text-[40px] font-bold leading-none tracking-[-0.035em] sm:text-[56px]">{p.v}</div>
              <div className="mt-3 text-[16px] font-semibold">{p.k}</div>
              <div className="num mt-1 text-[14px] text-ink3">{p.d}</div>
            </Reveal>
          ))}
        </div>
      </section>

      <ProblemSolution />
      <HowItWorks />
      <Results />

      {/* Close */}
      <section className="mx-auto max-w-[1200px] px-5 py-28 text-center sm:py-36">
        <Reveal>
          <h2 className="display mx-auto max-w-[760px] text-[40px] font-bold leading-[1.04] tracking-[-0.035em] sm:text-[64px]">See it hold the line, live.</h2>
          <Link href="/dashboard" className="press group mt-10 inline-flex items-center gap-2 rounded-full bg-ink px-7 py-4 text-[17px] font-semibold text-white hover:bg-black">
            {CTA}<ArrowRight size={18} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Reveal>
      </section>

      <footer className="border-t border-hair">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-[13px] text-ink3">
          <div className="flex items-center gap-2.5"><Mark size={22} /><span className="font-semibold text-ink2">PathQoS</span></div>
          <div className="flex gap-6">
            <Link href="/policy" className="hover:text-ink">Policy</Link>
            <Link href="/experiments" className="hover:text-ink">Experiments</Link>
            <Link href="/system" className="hover:text-ink">System</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <header className={cn('sticky top-0 z-50 transition-[background,border-color,backdrop-filter] duration-300',
      scrolled ? 'border-b border-hair bg-[rgba(251,251,253,.78)] backdrop-blur-xl backdrop-saturate-150' : 'border-b border-transparent')}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-5">
        <Link href="/" className="flex items-center gap-2.5"><Mark size={28} /><span className="text-[17px] font-semibold tracking-[-0.01em]">PathQoS</span></Link>
        <nav className="flex items-center gap-1 text-[14px]">
          <a href="#problem" className="hidden rounded-full px-3 py-1.5 text-ink2 hover:text-ink sm:block">Problem</a>
          <a href="#how" className="hidden rounded-full px-3 py-1.5 text-ink2 hover:text-ink sm:block">How it works</a>
          <a href="#numbers" className="hidden rounded-full px-3 py-1.5 text-ink2 hover:text-ink sm:block">Results</a>
          <InstallButton className="ml-2" />
          <Link href="/dashboard" className="press ml-2 rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-black">Dashboard</Link>
        </nav>
      </div>
    </header>
  );
}

function Mark({ size = 28 }: { size?: number }) {
  return (
    <span className="flex items-center justify-center rounded-[28%] bg-ink" style={{ width: size, height: size }} aria-hidden>
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 20 20" fill="none">
        <rect x="2" y="11" width="3.5" height="7" rx="1.75" fill="#fff" fillOpacity=".45" />
        <rect x="8.25" y="7" width="3.5" height="11" rx="1.75" fill="#fff" fillOpacity=".72" />
        <rect x="14.5" y="2" width="3.5" height="16" rx="1.75" fill="#34c759" />
      </svg>
    </span>
  );
}

/** Fades content up once it scrolls into view. */
function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={cn('transition-[opacity,transform] duration-700 ease-[cubic-bezier(.2,.8,.2,1)]', seen ? 'translate-y-0 opacity-100' : 'translate-y-5 opacity-0', className)}
      style={{ transitionDelay: `${delay}ms` }}>{children}</div>
  );
}

function Toggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <div role="radiogroup" className="relative inline-grid grid-cols-2 rounded-full bg-white/10 p-1 text-[14px] font-semibold">
      <span aria-hidden className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(.2,.9,.25,1.1)]"
        style={{ transform: on ? 'translateX(100%)' : 'none' }} />
      {[['Without', false], ['With PathQoS', true]].map(([l, v]) => (
        <button key={String(l)} role="radio" aria-checked={on === v} onClick={() => set(v as boolean)}
          className={cn('relative z-10 whitespace-nowrap rounded-full px-4 py-1.5 transition-colors', on === v ? 'text-ink' : 'text-white/60 hover:text-white')}>{l as string}</button>
      ))}
    </div>
  );
}

/* Seeded noise so the demo looks like a real trace and renders the same on server and client. */
function trace(n: number, seed: number, base: number, spread: number, spikes: number) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, (_, i) => {
    const wave = Math.sin(i / 6) * spread * 0.35;
    const spike = r() < spikes ? r() * spread * 1.6 : 0;
    return Math.max(2, base + wave + (r() - 0.5) * spread + spike);
  });
}
const N = 120;
const FIFO = trace(N * 2, 7, 150, 70, 0.08);
const PQ = trace(N * 2, 11, 10, 4, 0.03);

/** Hero demo: the delay a video call feels while a big download runs. */
function DelayDemo() {
  const [on, setOn] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setTick(x => (x + 1) % N), 90);
    return () => clearInterval(id);
  }, []);
  const data = (on ? PQ : FIFO).slice(tick, tick + N);
  const W = 900, H = 260, max = 320;
  const pts = data.map((v, i) => `${(i / (N - 1)) * W},${H - (Math.min(v, max) / max) * H}`);
  const now = data[data.length - 1];
  const color = on ? '#34c759' : '#ff453a';
  return (
    <div className="overflow-hidden rounded-[28px] bg-[#0b0b0f] p-5 text-left text-white shadow-[0_40px_100px_-40px_rgba(0,0,0,.6)] ring-1 ring-black/5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[13px] font-medium text-white/50">Video call delay during a 4K download</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="display num text-[44px] font-bold leading-none tracking-[-0.03em] transition-colors duration-500" style={{ color }}>{Math.round(now)}</span>
            <span className="text-[16px] font-medium text-white/50">ms</span>
            <span className={cn('ml-2 rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors duration-500', on ? 'bg-[#34c759]/15 text-[#30d158]' : 'bg-[#ff453a]/15 text-[#ff6961]')}>
              {on ? 'Smooth' : 'Frozen video'}
            </span>
          </div>
        </div>
        <Toggle on={on} set={setOn} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-6 h-[180px] w-full sm:h-[240px]" role="img" aria-label="Delay over time">
        <defs>
          <linearGradient id="fillg" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity=".35" /><stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[100, 200, 300].map(v => (
          <g key={v}>
            <line x1="0" x2={W} y1={H - (v / max) * H} y2={H - (v / max) * H} stroke="rgba(255,255,255,.08)" strokeDasharray="4 6" />
            <text x={W - 4} y={H - (v / max) * H - 6} textAnchor="end" fontSize="12" fill="rgba(255,255,255,.35)">{v} ms</text>
          </g>
        ))}
        <line x1="0" x2={W} y1={H - (150 / max) * H} y2={H - (150 / max) * H} stroke="rgba(255,159,10,.5)" />
        <text x="6" y={H - (150 / max) * H - 6} fontSize="12" fill="rgba(255,159,10,.8)">Calls start to break</text>
        <polygon points={`0,${H} ${pts.join(' ')} ${W},${H}`} fill="url(#fillg)" />
        <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" style={{ transition: 'stroke .5s' }} />
        <circle cx={W} cy={H - (Math.min(now, max) / max) * H} r="5" fill={color} />
      </svg>
    </div>
  );
}

function ProblemSolution() {
  const [on, setOn] = useState(false);
  const blocks = 14;
  return (
    <section id="problem" className="mx-auto max-w-[1200px] px-5 py-28 sm:py-36">
      <Reveal className="max-w-[760px]">
        <div className="text-[17px] font-semibold text-[#ff3b30]">The problem</div>
        <h2 className="display mt-3 text-[40px] font-bold leading-[1.04] tracking-[-0.035em] sm:text-[60px]">One download clogs the whole line.</h2>
        <p className="mt-5 text-[19px] leading-snug text-ink2">Routers queue everything in one line. A call’s tiny packets wait behind a mountain of download, and the video freezes.</p>
      </Reveal>

      <Reveal delay={100} className="mt-14">
        <div className="rounded-[32px] bg-[#0b0b0f] p-6 text-white sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-[15px] font-medium text-white/55">Your router’s queue</div>
            <Toggle on={on} set={setOn} />
          </div>
          <div className="mt-10 flex items-center gap-3 sm:gap-5">
            <Lane label="In" />
            <div className="relative flex h-[72px] flex-1 items-center gap-1 overflow-hidden rounded-[18px] bg-white/[.06] px-2 sm:gap-1.5">
              {Array.from({ length: blocks }, (_, i) => {
                const visible = on ? i < 2 : true;
                return (
                  <span key={i} className="h-11 flex-1 rounded-[8px] bg-white/25 transition-all duration-500 ease-[cubic-bezier(.2,.9,.25,1.1)]"
                    style={{ opacity: visible ? 1 : 0, transform: visible ? 'none' : 'scale(.6)', transitionDelay: `${(on ? blocks - i : i) * 18}ms` }} />
                );
              })}
              <span className="absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold text-black transition-all duration-700 ease-[cubic-bezier(.2,.9,.25,1.1)]"
                style={{ background: on ? '#34c759' : '#ff453a', right: on ? 'calc(100% - 52px)' : '8px', boxShadow: `0 0 24px ${on ? '#34c75999' : '#ff453a99'}` }}>CALL</span>
            </div>
            <Lane label="Out" />
          </div>
          <div className="mt-10 grid gap-6 border-t border-white/10 pt-8 sm:grid-cols-3">
            <Stat k="Call waits" v={on ? '10.6 ms' : '168 ms'} good={on} />
            <Stat k="Call quality" v={on ? '4.37 / 5' : '1.02 / 5'} good={on} />
            <Stat k="Download speed" v={on ? 'Kept' : 'Full, at a cost'} good />
          </div>
        </div>
      </Reveal>

      <Reveal className="mt-20 max-w-[760px]">
        <div className="text-[17px] font-semibold text-good">The fix</div>
        <h2 className="display mt-3 text-[40px] font-bold leading-[1.04] tracking-[-0.035em] sm:text-[60px]">Short queue. Calls go first.</h2>
        <p className="mt-5 text-[19px] leading-snug text-ink2">PathQoS tracks the real line speed, keeps the queue short, and lets live traffic skip ahead. Downloads barely notice.</p>
      </Reveal>
    </section>
  );
}

function Lane({ label }: { label: string }) {
  return <span className="hidden w-10 text-center text-[12px] font-semibold uppercase tracking-wider text-white/35 sm:block">{label}</span>;
}

function Stat({ k, v, good }: { k: string; v: string; good: boolean }) {
  return (
    <div>
      <div className="text-[14px] text-white/50">{k}</div>
      <div className={cn('display num mt-1 text-[30px] font-bold tracking-[-0.025em] transition-colors duration-500', good ? 'text-white' : 'text-[#ff6961]')}>{v}</div>
    </div>
  );
}

const STEPS = [
  { icon: Gauge, t: 'Measure', d: 'Finds the real line speed every second.', c: '#0a84ff' },
  { icon: Radar, t: 'Classify', d: 'Spots calls, games and bulk downloads.', c: '#5ac8fa' },
  { icon: ListChecks, t: 'Shape', d: 'Keeps the queue short, live traffic first.', c: '#34c759' },
  { icon: ShieldCheck, t: 'Verify', d: 'Checks each change, undoes bad ones.', c: '#ff9f0a' },
];

function HowItWorks() {
  const [active, setActive] = useState(0);
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (hold) return;
    const id = setInterval(() => setActive(a => (a + 1) % STEPS.length), 2600);
    return () => clearInterval(id);
  }, [hold]);
  return (
    <section id="how" className="bg-white py-28 sm:py-36">
      <div className="mx-auto max-w-[1200px] px-5">
        <Reveal className="max-w-[760px]">
          <div className="text-[17px] font-semibold text-accent">How it works</div>
          <h2 className="display mt-3 text-[40px] font-bold leading-[1.04] tracking-[-0.035em] sm:text-[60px]">A loop that runs every second.</h2>
        </Reveal>
        <div className="relative mt-20" onMouseLeave={() => setHold(false)}>
          <div aria-hidden className="absolute left-[12.5%] right-[12.5%] top-[38px] hidden h-[2px] rounded-full bg-hair lg:block">
            <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#0a84ff] via-[#34c759] to-[#ff9f0a] transition-[width] duration-700 ease-[cubic-bezier(.22,1,.36,1)]"
              style={{ width: `${(active / (STEPS.length - 1)) * 100}%` }} />
          </div>
          <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ icon: Icon, t, d, c }, i) => {
              const on = i === active;
              const done = i < active;
              return (
                <button key={t} onMouseEnter={() => { setHold(true); setActive(i); }} onFocus={() => { setHold(true); setActive(i); }} onClick={() => setActive(i)}
                  className="group relative flex flex-col items-center px-4 text-center outline-none">
                  <span className="relative z-10 rounded-[26px] bg-white p-1">
                    <span className="flex h-[68px] w-[68px] items-center justify-center rounded-[22px] text-white transition-all duration-500 ease-[cubic-bezier(.22,1,.36,1)]"
                      style={{
                        background: on || done ? `linear-gradient(160deg, ${c}, ${c}cc)` : '#e8e8ed',
                        color: on || done ? '#fff' : '#8e8e93',
                        transform: on ? 'scale(1.1)' : 'scale(1)',
                        boxShadow: on ? `0 18px 40px -14px ${c}, 0 0 0 6px ${c}22` : 'none',
                      }}>
                      <Icon size={30} strokeWidth={2} />
                    </span>
                  </span>
                  <div className="mt-6 text-[13px] font-semibold tabular-nums text-ink3">0{i + 1}</div>
                  <div className={cn('display mt-1 text-[26px] font-bold tracking-[-0.02em] transition-colors duration-500', on ? 'text-ink' : 'text-ink2')}>{t}</div>
                  <p className={cn('mt-2 max-w-[240px] text-[16px] leading-snug transition-colors duration-500', on ? 'text-ink' : 'text-ink3')}>{d}</p>
                  <span aria-hidden className="mt-5 h-[3px] w-14 overflow-hidden rounded-full bg-hair">
                    <span key={on && !hold ? `run-${active}` : 'idle'} className={cn('block h-full rounded-full', on && !hold && 'step-fill')}
                      style={{ background: c, width: on && hold ? '100%' : undefined }} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

const ROWS = [
  { t: 'Video call', u: 'ms p95 delay', a: 168, b: 10.6 },
  { t: 'Online game', u: 'ms p95 lag', a: 339, b: 20.3 },
  { t: 'Worst call spike', u: 'ms', a: 1360, b: 758 },
];

function Results() {
  return (
    <section id="numbers" className="bg-[#0b0b0f] py-28 text-white sm:py-36">
      <div className="mx-auto max-w-[1200px] px-5">
        <Reveal className="max-w-[760px]">
          <div className="text-[17px] font-semibold text-[#30d158]">Measured, not promised</div>
          <h2 className="display mt-3 text-[40px] font-bold leading-[1.04] tracking-[-0.035em] sm:text-[60px]">Same line. Same load. Far less waiting.</h2>
        </Reveal>
        <div className="mt-16 space-y-10">
          {ROWS.map((r, i) => (
            <Reveal key={r.t} delay={i * 90}>
              <Bars {...r} />
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-2 text-[14px] text-white/50">
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-white/30" />Ordinary router</span>
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#30d158]" />PathQoS</span>
          <Link href="/experiments" className="ml-auto inline-flex items-center gap-1 font-medium text-[#64d2ff] hover:underline">All experiments<ArrowRight size={14} /></Link>
        </Reveal>
      </div>
    </section>
  );
}

function Bars({ t, u, a, b }: { t: string; u: string; a: number; b: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [go, setGo] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setGo(true); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="grid items-center gap-4 lg:grid-cols-[220px_1fr]">
      <div>
        <div className="text-[20px] font-semibold">{t}</div>
        <div className="text-[14px] text-white/45">{u}</div>
      </div>
      <div className="space-y-2.5">
        {[[a, 'bg-white/25', 'text-white/70'], [b, 'bg-[#30d158]', 'text-[#30d158]']].map(([v, bg, tc], j) => (
          <div key={j} className="flex items-center gap-3">
            <div className="h-7 flex-1">
              <div className={cn('h-full rounded-full transition-[width] duration-[1200ms] ease-[cubic-bezier(.2,.8,.2,1)]', bg as string)}
                style={{ width: go ? `${Math.max(1.5, ((v as number) / a) * 100)}%` : '0%', transitionDelay: `${j * 150}ms` }} />
            </div>
            <span className={cn('num w-20 shrink-0 text-right text-[17px] font-semibold', tc as string)}>{v as number}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
