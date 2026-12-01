'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Leaf } from 'lucide-react';
import { Button } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { loginAction } from '../actions';

function Form() {
  const next = useSearchParams().get('next') ?? '/';
  const [pw, setPw] = useState('');
  const { pending, result, run } = useAction();
  return (
    <form className="w-full max-w-sm rounded-3xl border border-line bg-card p-8" onSubmit={(e) => { e.preventDefault(); run(() => loginAction(pw, next)); }}>
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-accent-ink"><Leaf size={19} /></span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">Glowleaf Creator Ops</h1>
      <p className="mt-1 text-sm text-muted">Manager sign-in</p>
      <input type="password" autoFocus className="field mt-6" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <Button className="mt-4 w-full" disabled={pending || !pw}>Sign in</Button>
      <div className="mt-3"><ResultLine result={result} /></div>
    </form>
  );
}

export default function Login() {
  return <main className="grid min-h-screen place-items-center bg-bg p-4"><Suspense><Form /></Suspense></main>;
}
