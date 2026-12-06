'use client';

import { Download, Check, Share } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

/* Chrome / Edge fire beforeinstallprompt once, possibly before React mounts, so it's captured at module load. */
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: PromptEvent | null = null;
let installed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());

if (typeof window !== 'undefined') {
  installed = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as PromptEvent; emit(); });
  window.addEventListener('appinstalled', () => { installed = true; deferred = null; emit(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

type Status = 'ready' | 'installed' | 'manual';
const snapshot = (): Status => (installed ? 'installed' : deferred ? 'ready' : 'manual');
const noop = () => () => {};
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

function useInstall() {
  const status = useSyncExternalStore(subscribe, snapshot, () => 'manual' as Status);
  const install = async () => {
    if (!deferred) return false;
    const e = deferred;
    await e.prompt();
    const { outcome } = await e.userChoice;
    deferred = null;
    if (outcome === 'accepted') installed = true;
    emit();
    return true;
  };
  return { status, install };
}

/** Where to find "install" when the browser gives us no prompt (Safari, Firefox, or a prompt already dismissed). */
function manualSteps() {
  if (typeof navigator === 'undefined') return '';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'Tap Share, then Add to Home Screen.';
  if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'In Safari, choose File › Add to Dock.';
  if (/Firefox/.test(ua)) return 'Firefox can’t install web apps. Open this page in Chrome or Edge.';
  return 'Use the install icon at the right end of the address bar, or the browser menu › Install PathQoS.';
}

/**
 * Install PathQoS as a desktop or phone app.
 * variant "pill": a labelled button (landing nav). variant "dock": an icon for the console's dock, label on hover.
 */
export function InstallButton({ variant = 'pill', className }: { variant?: 'pill' | 'dock'; className?: string }) {
  const { status, install } = useInstall();
  const [help, setHelp] = useState(false);
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!help) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setHelp(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close); };
  }, [help]);
  if (!mounted || status === 'installed') return null;

  const onClick = async () => { if (!(await install())) setHelp(h => !h); };
  const ios = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
  const Icon = ios ? Share : Download;

  return (
    <div ref={ref} className={cn('relative', className)}>
      {variant === 'pill' ? (
        <button type="button" onClick={onClick}
          className="press inline-flex items-center gap-1.5 rounded-full border border-hair bg-white/80 px-3.5 py-2 text-[14px] font-semibold text-ink backdrop-blur hover:bg-white">
          <Icon size={15} strokeWidth={2.2} />Install app
        </button>
      ) : (
        <button type="button" onClick={onClick} aria-label="Install PathQoS as an app"
          className="group press relative flex h-10 w-10 items-center justify-center rounded-[12px] bg-white/70 text-ink2 shadow-[inset_0_1px_0_rgba(255,255,255,.9),0_4px_12px_-6px_rgba(0,0,0,.25)] hover:text-accent">
          <Icon size={18} strokeWidth={2.1} />
          <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-50 ml-4 -translate-x-1.5 -translate-y-1/2 whitespace-nowrap rounded-[12px] border border-white/80 bg-white/85 px-3 py-1.5 text-[13px] font-semibold text-ink opacity-0 shadow-[0_12px_32px_-10px_rgba(15,40,80,.35)] backdrop-blur-2xl transition-all duration-300 ease-[cubic-bezier(.22,1,.36,1)] group-hover:translate-x-0 group-hover:opacity-100">
            Install as an app
          </span>
        </button>
      )}
      {help && (
        <div role="dialog" aria-label="How to install"
          className={cn('toast-in absolute z-50 w-[280px] rounded-[18px] border border-white/80 bg-white/90 p-4 text-left shadow-[0_24px_60px_-20px_rgba(15,40,80,.4)] backdrop-blur-2xl',
            variant === 'pill' ? 'right-0 top-full mt-2' : 'bottom-0 left-full ml-4')}>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-ink"><Check size={15} className="text-good-dot" />Install PathQoS</div>
          <p className="mt-1.5 text-[13px] leading-snug text-ink2">{manualSteps()}</p>
          <p className="mt-2 text-[12px] text-ink3">It opens in its own window, straight to the live console.</p>
        </div>
      )}
    </div>
  );
}
