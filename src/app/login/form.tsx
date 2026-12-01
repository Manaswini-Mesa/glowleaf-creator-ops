'use client';

import { useState } from 'react';
import { Leaf } from 'lucide-react';
import { Button } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { loginAction, signupAction } from '../actions';

export function LoginForm({ mode, next }: { mode: 'supabase' | 'password' | 'open'; next: string }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [creating, setCreating] = useState(false);
  const { pending, result, run } = useAction();
  const supa = mode === 'supabase';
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
    </form>
  );
}
