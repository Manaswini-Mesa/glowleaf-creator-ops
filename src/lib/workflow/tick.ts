import { db } from '../db';
import { gmailConnection, gmailGet, gmailListRecent } from '../email/gmail';
import { logEvent } from './core';
import { ingestIncoming, retryDeferredReplies } from './inbound';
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
    // Privacy: only ever read mail that belongs to Glowleaf outreach — replies in a thread we
    // started, or messages whose subject carries our outreach subject. Nothing else in the
    // mailbox is fetched or stored.
    const threads = new Set((await d.query<{ t: string }>(
      `select gmail_thread_id t from glowleaf.invitations i join glowleaf.batches b on b.id = i.batch_id
       where b.mode = 'live' and i.gmail_thread_id is not null`)).map((r) => r.t));
    const [inbox, bySubject] = [await gmailListRecent(100), await gmailListRecent(25, 'subject:("Glowleaf Creator Collaboration")')];
    const ids = [...new Set([...inbox.filter((m) => threads.has(m.threadId)), ...bySubject].map((m) => m.id))];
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
  const ai = await retryDeferredReplies();
  const jobs = await runDueJobs({ limit: 60 });
  return { recovered, gmail, ai, jobs, at: new Date().toISOString() };
}
