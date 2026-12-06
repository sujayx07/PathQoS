'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Segmented } from './ui';

/** Current view, kept in the URL hash so reload and back/forward land on the same view. The first id is the default. */
export function useHashTab<T extends string>(ids: readonly T[]): [T, (t: T) => void] {
  const [tab, setTabState] = useState<T>(ids[0]);
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as T;
      setTabState(ids.includes(h) ? h : ids[0]);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [ids]);
  const setTab = useCallback((t: T) => {
    setTabState(t);
    window.history.replaceState(null, '', t === ids[0] ? window.location.pathname : `#${t}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [ids]);
  return [tab, setTab];
}

export function ViewSwitch<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (t: T) => void; options: { value: T; label: ReactNode }[]; label: string;
}) {
  return (
    <div className="flex justify-center sm:justify-start">
      <Segmented ariaLabel={label} value={value} onChange={onChange} options={options} className="glass !bg-white/40" />
    </div>
  );
}

export function Count({ n, tone = 'accent' }: { n: number; tone?: 'accent' | 'bad' }) {
  return <span className={`num min-w-[18px] rounded-full px-1.5 text-[11px] font-semibold leading-[18px] text-white ${tone === 'bad' ? 'bg-bad-dot' : 'bg-accent'}`}>{n}</span>;
}

export function ViewIntro({ title, text }: { title: string; text: string }) {
  return (
    <div className="px-1">
      <h2 className="display text-[30px] font-semibold text-ink">{title}</h2>
      <p className="mt-0.5 max-w-[72ch] text-[15px] text-ink2">{text}</p>
    </div>
  );
}
