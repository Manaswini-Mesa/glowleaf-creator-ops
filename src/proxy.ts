import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySession } from './lib/session';

// Protects every page and API route except login and the cron endpoint (own secret).
// Sign-in is required whenever Supabase Auth (MANAGER_EMAILS) or MANAGER_PASSWORD is configured.
export async function proxy(req: NextRequest) {
  const protectedApp = !!(process.env.MANAGER_EMAILS?.trim() || process.env.MANAGER_PASSWORD?.trim());
  if (!protectedApp) return NextResponse.next();
  const { pathname } = req.nextUrl;
  if (pathname === '/login' || pathname.startsWith('/api/cron')) return NextResponse.next();
  const secret = (process.env.SESSION_SECRET || process.env.CRON_SECRET || '').trim();
  if (await verifySession(secret, req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };
