import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { tick } from '@/lib/workflow/tick';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Called every minute by Supabase Cron (pg_cron + pg_net) or Vercel Cron.
// Auth: "Authorization: Bearer <CRON_SECRET>" (Vercel Cron sends this automatically).
async function handle(req: Request) {
  const secret = env.cronSecret();
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json(await tick());
  } catch (e) {
    console.error('tick failed', e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
export const GET = handle;
export const POST = handle;
