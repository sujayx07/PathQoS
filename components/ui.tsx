import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

export function Card({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-lg border border-[var(--border-color)] bg-white', className)}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-2.5">
          <h2 className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">{title}</h2>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-lg border border-[var(--border-color)] bg-white px-3.5 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">{label}</div>
      <div className={cn('mt-1 text-xl font-semibold tabular-nums',
        tone === 'ok' && 'text-[var(--teal)]', tone === 'warn' && 'text-[var(--amber)]', tone === 'bad' && 'text-[var(--coral)]')}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{sub}</div>}
    </div>
  );
}

const BADGE: Record<string, string> = {
  ok: 'bg-[#E3F5F2] text-[#0B7A6B] border-[#BFE6DF]',
  warn: 'bg-[#FDF1E1] text-[#8F5300] border-[#F3D9B1]',
  bad: 'bg-[#FCE9E7] text-[#B23A31] border-[#F4C7C2]',
  info: 'bg-[#E8EEFD] text-[#2447C4] border-[#C9D6FA]',
  muted: 'bg-[#EEF3F9] text-[#52627A] border-[#D9E2EE]',
};

export function Badge({ tone = 'muted', children, className }: { tone?: keyof typeof BADGE; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium', BADGE[tone], className)}>{children}</span>;
}

export function Button({ children, onClick, tone = 'default', disabled, className, title }: {
  children: ReactNode; onClick?: () => void; tone?: 'default' | 'primary' | 'danger'; disabled?: boolean; className?: string; title?: string;
}) {
  return (
    <button type="button" title={title} onClick={onClick} disabled={disabled}
      className={cn('inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        tone === 'default' && 'border-[var(--border-color)] bg-white text-[var(--text-primary)] hover:bg-[var(--surface-soft)]',
        tone === 'primary' && 'border-[var(--cobalt)] bg-[var(--cobalt)] text-white hover:bg-[var(--cobalt-hover)]',
        tone === 'danger' && 'border-[#F4C7C2] bg-white text-[var(--coral)] hover:bg-[#FCE9E7]', className)}>
      {children}
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-[var(--border-color)] px-4 py-6 text-center text-[12px] text-[var(--text-secondary)]">{children}</div>;
}

export function Offline({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div className="mb-4 rounded-md border border-[#F4C7C2] bg-[#FCE9E7] px-4 py-3 text-[13px] text-[#8E2D26]">
      Controller API not reachable ({error}). Start it inside Linux with <code className="font-mono">sudo ./demo.sh serve</code>. Nothing on this page is shown until the backend answers.
    </div>
  );
}

export const CLASS_COLORS: Record<string, string> = {
  call: '#315CE8', gaming: '#7C5CBF', streaming: '#0F9D8A', bulk: '#B86B00', unknown: '#94A3B8',
  interactive: '#315CE8', besteffort: '#94A3B8',
};
