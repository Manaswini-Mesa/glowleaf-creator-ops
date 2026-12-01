import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySession } from './lib/session';

// Protects every page and API route except login, the cron endpoint (own secret)
// and the Google OAuth callback (state-checked). With no MANAGER_PASSWORD set the
// app runs open, and Settings shows a warning.
export async function proxy(req: NextRequest) {
  const password = process.env.MANAGER_PASSWORD?.trim();
  if (!password) return NextResponse.next();
  const { pathname } = req.nextUrl;
  if (pathname === '/login' || pathname.startsWith('/api/cron') || pathname.startsWith('/api/auth')) return NextResponse.next();
  const secret = (process.env.SESSION_SECRET || process.env.CRON_SECRET || '').trim();
  if (await verifySession(secret, req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };
