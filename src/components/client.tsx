'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button, cn } from './ui';
import type { ActionResult } from '@/app/actions';

export function useAction() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const router = useRouter();
  const run = (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      router.refresh();
      after?.(r);
    });
  return { pending, result, run, setResult };
}

export function ResultLine({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={cn('text-[13px]', result.ok ? 'text-[color:var(--ok)]' : 'text-[color:var(--bad)]')}>
      {result.ok ? result.message : result.error}
    </p>
  );
}

export function ActionButton({ action, children, variant = 'outline', size = 'sm', confirm, className }: {
  action: () => Promise<ActionResult>; children: ReactNode; variant?: 'accent' | 'pill' | 'ghost' | 'outline' | 'danger'; size?: 'sm' | 'md'; confirm?: string; className?: string;
}) {
  const { pending, result, run } = useAction();
  return (
    <span className="inline-flex flex-col items-start gap-1.5">
      <Button variant={variant} size={size} disabled={pending} className={className}
        onClick={() => { if (confirm && !window.confirm(confirm)) return; run(action); }}>
        {pending && <Loader2 size={14} className="animate-spin" />}{children}
      </Button>
      <ResultLine result={result} />
    </span>
  );
}
