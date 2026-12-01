import Link from 'next/link';
import clsx from 'clsx';
import type { ReactNode, ButtonHTMLAttributes } from 'react';

export const cn = clsx;

export function Card({ className, children, pad = true }: { className?: string; children: ReactNode; pad?: boolean }) {
  return <div className={cn('rounded-3xl border border-line bg-card', pad && 'p-6', className)}>{children}</div>;
}

export function CardTitle({ children, action, sub }: { children: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight">{children}</h2>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

type Variant = 'accent' | 'pill' | 'ghost' | 'outline' | 'danger';
const variants: Record<Variant, string> = {
  accent: 'bg-accent text-accent-ink hover:brightness-95',
  pill: 'bg-pill text-pill-ink hover:opacity-90',
  ghost: 'text-ink hover:bg-card-2',
  outline: 'border border-line text-ink hover:bg-card-2',
  danger: 'border border-[color:var(--bad)] text-[color:var(--bad)] hover:bg-[color:var(--bad-bg)]',
};
export const buttonClass = (v: Variant = 'accent', size: 'sm' | 'md' = 'md') =>
  cn('inline-flex items-center justify-center gap-2 rounded-full font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
    size === 'sm' ? 'h-8 px-3.5 text-[13px]' : 'h-11 px-5 text-sm', variants[v]);

export function Button({ variant = 'accent', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return <button {...p} className={cn(buttonClass(variant, size), className)} />;
}
export function LinkButton({ href, variant = 'accent', size = 'md', children, className }: { href: string; variant?: Variant; size?: 'sm' | 'md'; children: ReactNode; className?: string }) {
  return <Link href={href} className={cn(buttonClass(variant, size), className)}>{children}</Link>;
}

const TONES = {
  ok: 'bg-[color:var(--ok-bg)] text-[color:var(--ok)]',
  bad: 'bg-[color:var(--bad-bg)] text-[color:var(--bad)]',
  warn: 'bg-[color:var(--warn-bg)] text-[color:var(--warn)]',
  info: 'bg-[color:var(--info-bg)] text-[color:var(--info)]',
  idle: 'bg-[color:var(--idle-bg)] text-[color:var(--idle)]',
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = 'idle', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium', TONES[tone], className)}>{children}</span>;
}

const STATUS: Record<string, [Tone, string]> = {
  CONFIRMED: ['ok', 'Confirmed'], DECLINED: ['bad', 'Declined'], NO_RESPONSE: ['idle', 'No response'], ESCALATED: ['warn', 'Escalated'],
  VALIDATED: ['idle', 'Queued'], OUTREACH_SENT: ['info', 'Outreach sent'], AWAITING_REPLY: ['info', 'Awaiting reply'], REMINDER_SENT: ['info', 'Reminder sent'],
  NEGOTIATING: ['info', 'Negotiating'], CLARIFICATION_SENT: ['info', 'Clarification sent'], MANAGER_REVIEW: ['warn', 'Manager review'], FINALIZED: ['idle', 'Finalized'],
  PROCESSING: ['info', 'Processing'], COMPLETED: ['ok', 'Completed'], PENDING: ['warn', 'Pending'], RESOLVED: ['ok', 'Resolved'], EXPIRED: ['idle', 'Expired'],
  INVALID: ['bad', 'Invalid'],
};
export function StatusBadge({ status }: { status: string }) {
  const [tone, label] = STATUS[status] ?? ['idle', status.replace(/_/g, ' ').toLowerCase()];
  return <Badge tone={tone}>{label}</Badge>;
}

export function SimTag() {
  return <Badge tone="idle" className="font-mono !text-[10px] uppercase tracking-wider">sim</Badge>;
}

export function PageHeader({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[34px] font-semibold leading-tight tracking-tight sm:text-[40px]">{title}</h1>
        {sub && <p className="mt-1.5 text-[15px] text-muted">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: ReactNode; accent?: boolean }) {
  return (
    <div className={cn('rounded-3xl border p-5', accent ? 'border-transparent bg-accent text-accent-ink' : 'border-line bg-card')}>
      <div className={cn('text-xs', accent ? 'opacity-70' : 'text-muted')}>{label}</div>
      <div className="num mt-2 text-[28px] font-semibold leading-none tracking-tight">{value}</div>
      {hint && <div className={cn('mt-2 text-xs', accent ? 'opacity-70' : 'text-muted')}>{hint}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-line bg-card px-6 py-16 text-center">
      <div className="text-lg font-semibold tracking-tight">{title}</div>
      {children && <div className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'warn', title, children }: { tone?: Tone; title?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn('rounded-2xl px-4 py-3 text-sm', TONES[tone])}>
      {title && <div className="font-semibold">{title}</div>}
      <div className={cn(title && 'mt-0.5', 'opacity-90')}>{children}</div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Tabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div className="mb-5 flex flex-wrap gap-1.5">
      {items.map((t) => (
        <Link key={t.key} href={t.href} className={cn('inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] transition',
          t.key === active ? 'bg-accent font-medium text-accent-ink' : 'border border-line text-muted hover:text-ink')}>
          {t.label}
          {t.count != null && <span className={cn('num text-[11px]', t.key === active ? 'opacity-70' : 'text-faint')}>{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}
