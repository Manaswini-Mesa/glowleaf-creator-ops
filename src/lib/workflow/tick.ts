import { db } from '../db';
import { gmailConnection, gmailGet, gmailListRecent } from '../email/gmail';
import { logEvent } from './core';
import { ingestIncoming } from './inbound';
import { recoverStaleJobs, runDueJobs } from './jobs';

/** Polls the connected mailbox for new creator replies (only while a live batch is running). */
export async function pollGmail() {
  const d = await db();
  const [{ n }] = await d.query<{ n: number }>(`select count(*)::int n from glowleaf.batches where mode = 'live' and status in ('PROCESSING','COMPLETED') and started_at > now() - interval '7 days'`);
  if (!n) return { polled: false, ingested: 0 };
  const conn = await gmailConnection();
  if (!conn.connected) return { polled: false, ingested: 0, error: 'Gmail not connected' };
  let ingested = 0;
  try {
    const ids = await gmailListRecent(25);
    if (!ids.length) return { polled: true, ingested: 0 };
    const known = new Set((await d.query<{ g: string }>(`select gmail_message_id g from glowleaf.messages where gmail_message_id = any($1::text[])`, [ids])).map((r) => r.g));
    for (const id of ids.filter((x) => !known.has(x))) {
      const out = await ingestIncoming(await gmailGet(id));
      if (out.status !== 'duplicate') ingested++;
    }
    return { polled: true, ingested };
  } catch (e) {
    await logEvent(d, { type: 'GMAIL_POLL_FAILED', details: { error: (e as Error).message } });
    return { polled: true, ingested, error: (e as Error).message };
  }
}

/** One scheduler pass. Safe to call concurrently and repeatedly (cron, simulation panel). */
export async function tick() {
  const recovered = await recoverStaleJobs();
  const gmail = await pollGmail();
  const jobs = await runDueJobs({ limit: 60 });
  return { recovered, gmail, jobs, at: new Date().toISOString() };
}
