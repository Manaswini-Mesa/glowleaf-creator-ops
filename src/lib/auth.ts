import { env } from './env';

/**
 * Manager sign-in through Supabase Auth (email + password). Only addresses listed
 * in MANAGER_EMAILS may sign in or create an account. Supabase is called
 * server-side with the public anon key; the app then issues its own signed cookie.
 */
export const managerEmails = () =>
  (process.env.MANAGER_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

export type AuthMode = 'supabase' | 'password' | 'open';
export function authMode(): AuthMode {
  if (env.supabaseUrl() && env.supabaseAnonKey() && managerEmails().length) return 'supabase';
  if (env.managerPassword()) return 'password';
  return 'open';
}

export const isAllowedManager = (email: string) => managerEmails().includes(email.trim().toLowerCase());

async function supa(path: string, body: unknown) {
  const res = await fetch(`${env.supabaseUrl().replace(/\/$/, '')}/auth/v1${path}`, {
    method: 'POST',
    headers: { apikey: env.supabaseAnonKey(), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, j };
}

export async function supabaseSignIn(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await supa('/token?grant_type=password', { email, password });
  if (r.ok && r.j.access_token) return { ok: true };
  const msg = String(r.j.error_description ?? r.j.msg ?? r.j.message ?? '');
  if (/confirm/i.test(msg)) return { ok: false, error: 'Confirm your email first. Check your inbox for the Supabase confirmation link.' };
  return { ok: false, error: 'Incorrect email or password.' };
}

export async function supabaseSignUp(email: string, password: string): Promise<{ ok: true; session: boolean } | { ok: false; error: string }> {
  const r = await supa('/signup', { email, password });
  if (!r.ok) return { ok: false, error: String(r.j.msg ?? r.j.error_description ?? r.j.message ?? 'Could not create the account.') };
  return { ok: true, session: !!r.j.access_token };
}
