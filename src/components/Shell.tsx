'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Home, Megaphone, Users, Send, AlertTriangle, Mail, Settings, FlaskConical, Plus, PanelLeft, Sun, Moon, Leaf, X, Menu,
} from 'lucide-react';
import { cn } from './ui';

const NAV = [
  { href: '/', label: 'Overview', icon: Home },
  { href: '/campaigns', label: 'Campaigns', icon: Megaphone },
  { href: '/creators', label: 'Creator Database', icon: Users },
  { href: '/invitations', label: 'Invitations', icon: Send },
  { href: '/escalations', label: 'Escalations', icon: AlertTriangle, badge: 'escalations' as const },
  { href: '/email', label: 'Email Activity', icon: Mail, badge: 'review' as const },
  { href: '/simulation', label: 'Simulation', icon: FlaskConical },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function Shell({ children, mode, counts, liveAllowed, viewer }: { viewer: { email: string; role: 'manager' | 'demo' } | null; children: ReactNode; mode: 'simulation' | 'live'; counts: { escalations: number; review: number }; liveAllowed: boolean }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(true);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  useEffect(() => setMobile(false), [path]);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('glowleaf-theme', next ? 'dark' : 'light'); } catch {}
  };
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));

  const sidebar = (
    <div className="flex h-full flex-col px-5 pb-5 pt-6">
      <div className="flex items-center justify-between px-1">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-accent-ink"><Leaf size={17} strokeWidth={2.2} /></span>
          <span className="text-[17px] font-semibold tracking-tight">Glowleaf</span>
        </Link>
        <span className="text-xs text-muted">Creator Ops</span>
      </div>
      <Link href="/upload" className="mt-8 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-pill text-[15px] font-medium text-pill-ink transition hover:opacity-90">
        <Plus size={16} /> New campaign
      </Link>
      <nav className="mt-4 flex flex-col gap-1">
        {NAV.map((n) => {
          const Icon = n.icon;
          const badge = n.badge ? counts[n.badge] : 0;
          if (n.href === '/simulation' && mode === 'live') return null;
          return (
            <Link key={n.href} href={n.href} className={cn('flex h-12 items-center gap-3 rounded-full px-5 text-[15px] transition',
              active(n.href) ? 'bg-accent font-medium text-accent-ink' : 'text-ink/85 hover:bg-card')}>
              <Icon size={17} strokeWidth={1.9} />
              <span className="flex-1">{n.label}</span>
              {badge > 0 && <span className={cn('num grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold',
                active(n.href) ? 'bg-accent-ink text-accent' : 'bg-[color:var(--warn-bg)] text-[color:var(--warn)]')}>{badge}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto space-y-3 px-2 pt-6 text-[13px] leading-relaxed text-muted">
        {viewer?.role === 'demo' && <p className="rounded-2xl bg-accent px-3 py-2 text-accent-ink"><b>Demo account.</b> Simulation only. Nothing you do here sends real email.</p>}
        {viewer?.role === 'manager' && viewer.email !== 'local' && <p className="truncate">Signed in as <span className="text-ink">{viewer.email}</span></p>}
        {mode === 'simulation' || viewer?.role === 'demo' ? (
          <p><span className="font-medium text-ink">Simulation mode.</span> No real emails are sent. Creator replies are simulated and every message lands in a local outbox.</p>
        ) : (
          <p><span className="font-medium text-[color:var(--bad)]">Live mode.</span> New campaigns send real emails through Gmail.</p>
        )}
        {!liveAllowed && mode === 'simulation' && <p className="text-faint">Live sending is locked by EMAIL_MODE.</p>}
        <Link href="/settings" className="underline underline-offset-2 hover:text-ink">Mode &amp; settings</Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-bg p-0 lg:p-2">
      <aside className={cn('sticky top-2 hidden h-[calc(100vh-1rem)] shrink-0 transition-[width] duration-200 lg:block', collapsed ? 'w-0 overflow-hidden' : 'w-[300px]')}>{sidebar}</aside>
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 left-0 w-[290px] bg-bg">
            <button aria-label="Close menu" onClick={() => setMobile(false)} className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full hover:bg-card"><X size={17} /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <main className="min-w-0 flex-1 rounded-none bg-panel lg:rounded-[28px]">
        <div className="flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-5">
          <button aria-label="Toggle sidebar" onClick={() => (window.innerWidth < 1024 ? setMobile(true) : setCollapsed((c) => !c))}
            className="grid h-12 w-12 place-items-center rounded-full bg-card text-muted transition hover:text-ink">
            <span className="hidden lg:block"><PanelLeft size={18} /></span><span className="lg:hidden"><Menu size={18} /></span>
          </button>
          <button aria-label="Toggle theme" onClick={toggleTheme} className="grid h-10 w-10 place-items-center rounded-full text-muted transition hover:bg-card hover:text-ink">
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
        <div className="mx-auto max-w-[1240px] px-4 pb-16 pt-6 sm:px-8 lg:px-14">{children}</div>
      </main>
    </div>
  );
}
