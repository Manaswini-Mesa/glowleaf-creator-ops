import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';
import { authUrl } from '@/lib/email/gmail';
import { randomId } from '@/lib/crypto';
import { isDemoViewer } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET() {
  if (await isDemoViewer()) return NextResponse.redirect(`${env.appUrl()}/settings?gmail=demo`);
  if (!env.googleClientId() || !env.googleClientSecret()) {
    return NextResponse.redirect(`${env.appUrl()}/settings?gmail=missing-client`);
  }
  const state = randomId(16);
  (await cookies()).set('glowleaf_oauth_state', state, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 600 });
  return NextResponse.redirect(authUrl(state));
}
