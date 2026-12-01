'use client';

import { useState } from 'react';
import { Leaf } from 'lucide-react';
import { Button } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { loginAction, signupAction } from '../actions';

export function LoginForm({ mode, next, demo }: { mode: 'supabase' | 'password' | 'open'; next: string; demo: { email: string; password: string } | null }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [creating, setCreating] = useState(false);
  const { pending, result, run } = useAction();
  const supa = mode === 'supabase' || !!demo;
  return (
    <form className="w-full max-w-sm rounded-3xl border border-line bg-card p-8"
      onSubmit={(e) => { e.preventDefault(); run(() => (creating ? signupAction(email, pw) : loginAction(email, pw, next)), (r) => { if (r.ok && creating) setCreating(false); }); }}>
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-accent-ink"><Leaf size={19} /></span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">Glowleaf Creator Ops</h1>
      <p className="mt-1 text-sm text-muted">{creating ? 'Create your manager account' : 'Manager sign-in'}</p>
      {supa && <input type="email" autoComplete="email" autoFocus className="field mt-6" placeholder="Work email" value={email} onChange={(e) => setEmail(e.target.value)} />}
      <input type="password" autoComplete={creating ? 'new-password' : 'current-password'} autoFocus={!supa} className={`field ${supa ? 'mt-3' : 'mt-6'}`}
        placeholder={creating ? 'Choose a password (8+ characters)' : 'Password'} value={pw} onChange={(e) => setPw(e.target.value)} />
      <Button className="mt-4 w-full" disabled={pending || !pw || (supa && !email)}>{creating ? 'Create account' : 'Sign in'}</Button>
      <div className="mt-3"><ResultLine result={result} /></div>
      {supa && (
        <button type="button" onClick={() => setCreating((c) => !c)} className="mt-4 text-xs text-muted underline underline-offset-2 hover:text-ink">
          {creating ? 'I already have an account' : 'First time? Create your account'}
        </button>
      )}
      {supa && <p className="mt-3 text-[11px] text-faint">Secured by Supabase Auth. Only approved manager emails can sign in.</p>}
      {demo && !creating && (
        <div className="mt-6 rounded-2xl border border-dashed border-line bg-card-2 p-4 text-sm">
          <div className="font-semibold">Demo login</div>
          <p className="mt-1 text-xs text-muted">Simulation only: explore everything and test negotiations. It can&apos;t send real email or change settings.</p>
          <dl className="mt-3 space-y-1 font-mono text-[13px]">
            <div className="flex gap-2"><dt className="w-20 text-muted">Email</dt><dd className="select-all">{demo.email}</dd></div>
            <div className="flex gap-2"><dt className="w-20 text-muted">Password</dt><dd className="select-all">{demo.password}</dd></div>
          </dl>
          <Button type="button" variant="outline" size="sm" className="mt-3" disabled={pending}
            onClick={() => { setEmail(demo.email); setPw(demo.password); run(() => loginAction(demo.email, demo.password, next)); }}>
            Sign in with demo login
          </Button>
        </div>
      )}
    </form>
  );
}
