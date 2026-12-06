'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export { CLASS_COLORS } from '@/lib/labels';

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'muted';

export function Card({ title, subtitle, right, children, className, bodyClass, id }: {
  title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; id?: string;
}) {
  return (
    <section id={id} className={cn('glass min-w-0 rounded-[22px]', className)}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            {title && <h2 className="display text-[20px] font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[14px] leading-snug text-ink2">{subtitle}</p>}
          </div>
          {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
        </header>
      )}
      <div className={cn('px-5 pb-5 pt-4 sm:px-6', !title && !right && 'pt-5', bodyClass)}>{children}</div>
    </section>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 px-1 pt-2">
      <h3 className="display text-[24px] font-semibold text-ink">{children}</h3>
      {right}
    </div>
  );
}

const TONE_TEXT: Record<Tone, string> = { good: 'text-good', warn: 'text-warn', bad: 'text-bad', info: 'text-accent', muted: 'text-ink2' };
const TONE_DOT: Record<Tone, string> = { good: 'bg-good-dot', warn: 'bg-warn-dot', bad: 'bg-bad-dot', info: 'bg-accent', muted: 'bg-ink3' };
const TONE_SOFT: Record<Tone, string> = {
  good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', info: 'bg-accent-soft text-accent', muted: 'bg-fill text-ink2',
};

export function Dot({ tone = 'muted', pulse, className }: { tone?: Tone; pulse?: boolean; className?: string }) {
  return (
    <span className={cn('relative inline-flex h-2 w-2 shrink-0 rounded-full', TONE_DOT[tone], className)}>
      {pulse && <span className={cn('pulse absolute inset-0 rounded-full', TONE_TEXT[tone])} />}
    </span>
  );
}

export function Kpi({ label, value, unit, sub, tone, size = 'md', children }: {
  label: string; value: string; unit?: string; sub?: ReactNode; tone?: Tone; size?: 'lg' | 'md' | 'sm'; children?: ReactNode;
}) {
  const empty = value === '—';
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-[14px] font-medium text-ink2">
        {tone && !empty && <Dot tone={tone} />}
        <span className="truncate">{label}</span>
      </div>
      <div className={cn('display num mt-1 flex items-baseline gap-1 font-semibold leading-none',
        size === 'lg' ? 'text-[32px] sm:text-[44px]' : size === 'md' ? 'text-[30px] sm:text-[32px]' : 'text-[24px]',
        empty ? 'text-ink3' : tone && tone !== 'good' ? TONE_TEXT[tone] : 'text-ink')}>
        <span className="transition-colors duration-500">{value}</span>
        {unit && !empty && <span className={cn('font-medium text-ink2', size === 'lg' ? 'text-[15px] sm:text-[19px]' : size === 'md' ? 'text-[16px]' : 'text-[14px]')}>{unit}</span>}
      </div>
      {sub && <div className="mt-1.5 text-[13px] leading-snug text-ink3">{sub}</div>}
      {children}
    </div>
  );
}

export function Badge({ tone = 'muted', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[13px] font-medium', TONE_SOFT[tone], className)}>
      {dot && <Dot tone={tone} />}
      {children}
    </span>
  );
}

export function Button({ children, onClick, tone = 'secondary', size = 'md', disabled, className, title, type = 'button' }: {
  children: ReactNode; onClick?: () => void; tone?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'dark';
  size?: 'sm' | 'md' | 'lg'; disabled?: boolean; className?: string; title?: string; type?: 'button' | 'submit';
}) {
  return (
    <button type={type} title={title} onClick={onClick} disabled={disabled}
      className={cn('press inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' && 'h-8 px-3.5 text-[13px]', size === 'md' && 'h-10 px-[18px] text-[14px]', size === 'lg' && 'h-12 px-6 text-[16px]',
        tone === 'primary' && 'bg-accent text-white shadow-[0_6px_16px_-6px_rgba(0,113,227,.6)] hover:bg-[#0077ed]',
        tone === 'secondary' && 'bg-fill text-ink hover:bg-[rgba(118,118,128,.2)]',
        tone === 'danger' && 'bg-bad-soft text-bad hover:bg-[rgba(255,59,48,.2)]',
        tone === 'ghost' && 'text-accent hover:bg-accent-soft',
        tone === 'dark' && 'bg-ink text-white hover:bg-black', className)}>
      {children}
    </button>
  );
}

export function Empty({ children, icon, compact }: { children: ReactNode; icon?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-3 rounded-2xl bg-fill2 text-[14px] text-ink2', compact ? 'px-4 py-3' : 'flex-col justify-center px-6 py-8 text-center')}>
      {icon && <span className={cn('text-ink3', !compact && 'mb-0.5')}>{icon}</span>}
      <div className="leading-relaxed">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('shimmer rounded-xl', className)} />;
}

export function Offline({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div className="glass page-in flex items-start gap-3 rounded-[18px] border-[rgba(255,59,48,.25)] px-5 py-4">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bad-soft text-bad"><AlertTriangle size={16} /></span>
      <div className="text-[14px] leading-relaxed text-ink">
        <div className="font-semibold">The controller is not answering</div>
        <div className="text-ink2">
          Start it inside Linux with <code className="rounded-md bg-fill px-1.5 py-0.5 font-mono text-[13px] text-ink">sudo ./demo.sh serve</code>.
          Data appears here as soon as it responds. <span className="text-ink3">({error})</span>
        </div>
      </div>
    </div>
  );
}

type SegOption<T> = { value: T; label: ReactNode; title?: string };

/** iOS-style segmented control with a sliding thumb. */
export function Segmented<T extends string | number>({ options, value, onChange, disabled, size = 'md', className, ariaLabel, stretch }: {
  options: SegOption<T>[]; value: T | null | undefined; onChange: (v: T) => void; disabled?: boolean;
  size?: 'sm' | 'md'; className?: string; ariaLabel?: string; stretch?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const measure = useCallback(() => {
    const el = wrap.current?.querySelector<HTMLElement>('[data-on="true"]');
    setThumb(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
  }, []);
  useLayoutEffect(measure, [measure, value, options.length]);
  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [measure]);
  return (
    <div ref={wrap} role="radiogroup" aria-label={ariaLabel}
      className={cn('relative inline-flex max-w-full overflow-x-auto rounded-[11px] bg-fill p-[3px] [scrollbar-width:none]', stretch && 'flex w-full', disabled && 'opacity-50', className)}>
      {thumb && (
        <span aria-hidden className="absolute bottom-[3px] top-[3px] rounded-[8px] bg-white shadow-[0_3px_8px_rgba(0,0,0,.12),0_0_0_0.5px_rgba(0,0,0,.04)] transition-all duration-300 ease-[cubic-bezier(.2,.8,.2,1)]"
          style={{ left: thumb.left, width: thumb.width }} />
      )}
      {options.map(o => {
        const on = o.value === value;
        return (
          <button key={String(o.value)} type="button" role="radio" aria-checked={on} data-on={on} title={o.title} disabled={disabled}
            onClick={() => !on && onChange(o.value)}
            className={cn('press relative z-[1] inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium disabled:cursor-not-allowed',
              size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-4 text-[14px]', stretch && 'flex-1',
              on ? 'text-ink' : 'text-ink2 hover:text-ink')}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn('inline-flex cursor-pointer select-none items-center gap-2.5 text-[14px] text-ink2', disabled && 'cursor-not-allowed opacity-50')}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-300', checked ? 'bg-good-dot' : 'bg-[rgba(120,120,128,.24)]')}>
        <span className={cn('absolute left-[2px] top-[2px] h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,.2)] transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]',
          checked && 'translate-x-[18px]')} />
      </button>
      {label}
    </label>
  );
}

export function Disclosure({ summary, children, defaultOpen, className }: { summary: ReactNode; children: ReactNode; defaultOpen?: boolean; className?: string }) {
  return (
    <details open={defaultOpen} className={cn('group', className)}>
      <summary className="press inline-flex items-center gap-1 rounded-full py-1 text-[14px] font-medium text-accent hover:opacity-80">
        <ChevronRight size={15} className="chev" />{summary}
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

export function Toast({ tone, text, onClose }: { tone: 'ok' | 'bad'; text: string; onClose: () => void }) {
  useEffect(() => { const id = setTimeout(onClose, 5000); return () => clearTimeout(id); }, [text, onClose]);
  return (
    <div role="status" className="glass-dark toast-in fixed bottom-6 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full py-2.5 pl-3 pr-2 text-[14px] text-white">
      <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full', tone === 'ok' ? 'bg-good-dot' : 'bg-bad-dot')}>
        {tone === 'ok' ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}
      </span>
      <span className="min-w-0 truncate">{text}</span>
      <button type="button" aria-label="Dismiss" onClick={onClose} className="press flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"><X size={14} /></button>
    </div>
  );
}

export function ProgressRing({ value, size = 64, stroke = 6, color = '#0071e3', children }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(118,118,128,.16)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, value)))} style={{ transition: 'stroke-dashoffset .6s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

export const STEP_LABEL: Record<string, string> = {
  snapshot: 'Snapshot', apply: 'Apply', readback: 'Read back', verify: 'Verify', committed: 'Commit', rolled_back: 'Roll back', rejected: 'Rejected by shield',
};

export function Stepper({ steps, small }: { steps: { step: string; ok: boolean }[]; small?: boolean }) {
  return (
    <ol className="flex flex-wrap items-start gap-y-3">
      {steps.map((st, i) => {
        const color = !st.ok ? 'bg-bad-dot' : st.step === 'rolled_back' ? 'bg-warn-dot' : 'bg-good-dot';
        return (
          <li key={i} className="flex items-start">
            <div className={cn('flex flex-col items-center gap-1.5 text-center', small ? 'w-[68px]' : 'w-[88px]')}>
              <span className={cn('flex items-center justify-center rounded-full text-white shadow-[0_3px_8px_-3px_rgba(0,0,0,.3)]', small ? 'h-5 w-5' : 'h-7 w-7', color)}>
                {st.ok ? <Check size={small ? 11 : 14} strokeWidth={3} /> : <X size={small ? 11 : 14} strokeWidth={3} />}
              </span>
              <span className="text-[12px] font-medium leading-tight text-ink2">{STEP_LABEL[st.step] ?? st.step}</span>
            </div>
            {i < steps.length - 1 && <span className={cn('h-[2px] w-4 rounded-full bg-[rgba(60,60,67,.15)]', small ? 'mt-2.5' : 'mt-3.5')} aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

export function Row({ k, v, mono }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-hair py-2.5 text-[14px] last:border-0">
      <span className="text-ink2">{k}</span>
      <span className={cn('min-w-0 truncate text-right font-medium text-ink', mono && 'font-mono text-[13px]')}>{v}</span>
    </div>
  );
}
