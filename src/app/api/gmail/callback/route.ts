import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';
import { completeOAuth } from '@/lib/email/gmail';
import { db } from '@/lib/db';
import { logEvent } from '@/lib/workflow/core';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get('glowleaf_oauth_state')?.value;
  jar.delete('glowleaf_oauth_state');
  const back = (q: string) => NextResponse.redirect(`${env.appUrl()}/settings?${q}`);
  if (url.searchParams.get('error')) return back(`gmail=denied`);
  const code = url.searchParams.get('code');
  if (!code || !expected || url.searchParams.get('state') !== expected) return back('gmail=bad-state');
  try {
    const email = await completeOAuth(code);
    await logEvent(await db(), { type: 'GMAIL_CONNECTED', details: { email } });
    return back('gmail=connected');
  } catch (e) {
    return back(`gmail=error&reason=${encodeURIComponent((e as Error).message.slice(0, 200))}`);
  }
}
