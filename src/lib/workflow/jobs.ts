import { db, type Db } from '../db';
import { env } from '../env';
import { addMinutes, now } from '../clock';
import { getSettings } from '../settings';
import { sendEmail, isRetryable } from '../email/transport';
import { initialEmail, reminderEmail, summaryLines, SUMMARY_SUBJECT, type TemplateInvite } from '../email/templates';
import type { Batch, Creator, EmailJob, Invitation, Mode } from '../types';
import { cancelPendingJobs, enqueueJob, isSuppressed, lockInvitation, logEvent, updateInvitation } from './core';

const MAX_RETRIES = 3;
const BACKOFF_MIN = [1, 5, 15];
const STALE_MINUTES = 5;

export async function loadInvite(t: Db, invitationId: string) {
  const [r] = await t.query<Invitation & { c_name: string; c_email: string; c_creator_id: string; campaign_name: string; b_mode: Mode; b_status: Batch['status']; b_deadline: Date | null }>(
    `select i.*, c.name c_name, c.email c_email, c.creator_id c_creator_id, cp.campaign_name, b.mode b_mode, b.status b_status, b.deadline_at b_deadline
     from glowleaf.invitations i join glowleaf.creators c on c.id = i.creator_id
     join glowleaf.campaigns cp on cp.id = i.campaign_id join glowleaf.batches b on b.id = i.batch_id
     where i.id = $1`,
    [invitationId],
  );
  return r ?? null;
}
export type LoadedInvite = NonNullable<Awaited<ReturnType<typeof loadInvite>>>;

export const templateOf = (r: LoadedInvite): TemplateInvite => ({
  invite_id: r.invite_id, creatorName: r.c_name, campaign: r.campaign_name, deliverables: r.deliverables, post_deadline: r.post_deadline,
});

/** Sends through the batch's transport and records the outbound message. Throws on failure; nothing is recorded as sent. */
export async function sendAndRecord(
  mode: Mode,
  m: { to: string[]; subject: string; body: string; kind: string; invitationId: string | null; batchId: string | null; threadId?: string | null; inReplyTo?: string | null; jobKey: string },
) {
  const d = await db();
  // Idempotency: if this job's email was already sent (e.g. crash after send), never send it again.
  const [prior] = await d.query<{ id: string; gmail_message_id: string; gmail_thread_id: string; rfc_message_id: string | null; simulated: boolean }>(
    `select id, gmail_message_id, gmail_thread_id, rfc_message_id, simulated from glowleaf.messages where job_key = $1`, [m.jobKey]);
  if (prior) return { gmailMessageId: prior.gmail_message_id, threadId: prior.gmail_thread_id, rfcMessageId: prior.rfc_message_id, simulated: prior.simulated, messageId: prior.id };
  if (mode === 'live' && (env.simulationForced() || !env.emailModeAllowsLive())) {
    throw Object.assign(new Error('Live sending is disabled by EMAIL_MODE/SIMULATION_MODE; email not sent.'), { permanent: true });
  }
  const res = await sendEmail(mode, { to: m.to, subject: m.subject, body: m.body, threadId: m.threadId ?? null, inReplyTo: m.inReplyTo ?? null });
  const [row] = await d.query<{ id: string }>(
    `insert into glowleaf.messages (invitation_id, batch_id, gmail_message_id, gmail_thread_id, rfc_message_id, job_key, direction, kind, sender, recipient, subject, body, simulated, sent_at, processing_status, created_at)
     values ($1,$2,$3,$4,$5,$13,'OUTBOUND',$6,$7,$8,$9,$10,$11,$12,'SENT',$12) returning id`,
    [m.invitationId, m.batchId, res.gmailMessageId, res.threadId, res.rfcMessageId, m.kind, res.simulated ? 'glowleaf (simulation)' : env.gmailSender(), m.to.join(', '), m.subject, m.body, res.simulated, now(), m.jobKey],
  );
  return { ...res, messageId: row.id };
}

async function lastRfcId(t: Db, invitationId: string) {
  const [r] = await t.query<{ rfc_message_id: string | null }>(
    `select rfc_message_id from glowleaf.messages where invitation_id = $1 and rfc_message_id is not null and kind not in ('ESCALATION','SUMMARY') order by created_at desc limit 1`,
    [invitationId],
  );
  return r?.rfc_message_id ?? null;
}

type Outcome = { status: 'DONE' | 'SKIPPED' | 'SUPPRESSED'; note?: string };

async function execInitial(job: EmailJob): Promise<Outcome> {
  const d = await db();
  const r = await loadInvite(d, job.invitation_id!);
  if (!r) return { status: 'SKIPPED', note: 'Invitation missing' };
  if (r.final_status || r.current_status !== 'VALIDATED') return { status: 'SKIPPED', note: `Already ${r.final_status ?? r.current_status}` };
  if (await isSuppressed(d, r.c_email)) {
    await d.tx(async (t) => {
      const inv = (await lockInvitation(t, r.id))!;
      await updateInvitation(t, inv, { current_status: 'FINALIZED', final_status: 'DECLINED', next_action: null, next_action_at: null }, 'OPTED_OUT_SKIPPED', { reason: 'Suppressed address; invitation not sent.' }, r.b_mode === 'simulation');
      await checkBatchCompletion(t, r.batch_id);
    });
    return { status: 'SUPPRESSED' };
  }
  const s = await getSettings();
  const mail = initialEmail(templateOf(r), r.offer_fee, s.email_signature);
  const sent = await sendAndRecord(r.b_mode, { to: [r.c_email], ...mail, kind: 'INITIAL', invitationId: r.id, batchId: r.batch_id, jobKey: job.idempotency_key });
  await d.tx(async (t) => {
    const inv = (await lockInvitation(t, r.id))!;
    const at = now();
    const reminderAt = addMinutes(at, s.reminder_minutes);
    const useReminder = s.max_reminders > 0 && (!r.b_deadline || reminderAt < new Date(r.b_deadline));
    await updateInvitation(t, inv, {
      current_status: 'AWAITING_REPLY', gmail_thread_id: sent.threadId, initial_email_sent_at: at, last_communication_at: at,
      next_action: useReminder ? 'Send reminder if no reply' : 'Mark no response at deadline', next_action_at: useReminder ? reminderAt : r.b_deadline,
    }, 'OUTREACH_SENT', { subject: mail.subject, gmail_message_id: sent.gmailMessageId, thread_id: sent.threadId, simulated: sent.simulated }, sent.simulated);
    if (useReminder) await enqueueJob(t, { type: 'REMINDER', key: `${r.invite_id}:reminder:1`, invitationId: r.id, batchId: r.batch_id, scheduledAt: reminderAt });
  });
  return { status: 'DONE' };
}

async function execReminder(job: EmailJob): Promise<Outcome> {
  const d = await db();
  const r = await loadInvite(d, job.invitation_id!);
  const s = await getSettings();
  if (!r) return { status: 'SKIPPED', note: 'Invitation missing' };
  const [{ n }] = await d.query<{ n: number }>(`select count(*)::int n from glowleaf.messages where invitation_id = $1 and direction = 'INBOUND'`, [r.id]);
  const [{ e }] = await d.query<{ e: number }>(`select count(*)::int e from glowleaf.escalations where invitation_id = $1 and escalation_status = 'PENDING'`, [r.id]);
  const reason =
    r.final_status ? `Invitation already ${r.final_status}` :
    r.current_status !== 'AWAITING_REPLY' ? `Status is ${r.current_status}` :
    n > 0 ? 'Creator has replied' :
    r.reminder_count >= s.max_reminders ? 'Reminder already sent' :
    e > 0 ? 'Escalation pending' :
    r.b_status !== 'PROCESSING' ? 'Campaign closed' : null;
  if (reason) {
    await logEvent(d, { invitationId: r.id, batchId: r.batch_id, type: 'REMINDER_SKIPPED', details: { reason } });
    return { status: 'SKIPPED', note: reason };
  }
  if (await isSuppressed(d, r.c_email)) return { status: 'SUPPRESSED' };
  const mail = reminderEmail(templateOf(r), r.offer_fee, s.email_signature);
  const sent = await sendAndRecord(r.b_mode, { to: [r.c_email], ...mail, kind: 'REMINDER', invitationId: r.id, batchId: r.batch_id, threadId: r.gmail_thread_id, inReplyTo: await lastRfcId(d, r.id), jobKey: job.idempotency_key });
  await d.tx(async (t) => {
    const inv = (await lockInvitation(t, r.id))!;
    await updateInvitation(t, inv, {
      current_status: 'REMINDER_SENT', reminder_count: inv.reminder_count + 1, last_communication_at: now(),
      next_action: 'Mark no response at deadline', next_action_at: r.b_deadline,
    }, 'REMINDER_SENT', { gmail_message_id: sent.gmailMessageId }, sent.simulated);
  });
  return { status: 'DONE' };
}

async function execReply(job: EmailJob): Promise<Outcome> {
  const d = await db();
  const p = job.payload as { to: string; subject: string; body: string; kind: string };
  const r = await loadInvite(d, job.invitation_id!);
  if (!r) return { status: 'SKIPPED', note: 'Invitation missing' };
  if (await isSuppressed(d, p.to)) return { status: 'SUPPRESSED' };
  const sent = await sendAndRecord(r.b_mode, { to: [p.to], subject: p.subject, body: p.body, kind: p.kind, invitationId: r.id, batchId: r.batch_id, threadId: r.gmail_thread_id, inReplyTo: await lastRfcId(d, r.id), jobKey: job.idempotency_key });
  await d.query(`update glowleaf.invitations set last_communication_at = $2 where id = $1`, [r.id, now()]);
  await logEvent(d, { invitationId: r.id, batchId: r.batch_id, type: `EMAIL_SENT_${p.kind}`, details: { subject: p.subject, gmail_message_id: sent.gmailMessageId }, simulated: sent.simulated });
  return { status: 'DONE' };
}

async function execEscalationNotice(job: EmailJob): Promise<Outcome> {
  const d = await db();
  const p = job.payload as { to: string[]; subject: string; body: string };
  const [b] = await d.query<Batch>(`select * from glowleaf.batches where id = $1`, [job.batch_id]);
  const s = await getSettings();
  if (!s.notify_escalations) return { status: 'SKIPPED', note: 'Escalation emails turned off in Settings' };
  const sent = await sendAndRecord(b.mode, { to: p.to, subject: p.subject, body: p.body, kind: 'ESCALATION', invitationId: job.invitation_id, batchId: job.batch_id, jobKey: job.idempotency_key });
  await logEvent(d, { invitationId: job.invitation_id, batchId: job.batch_id, type: 'ESCALATION_EMAIL_SENT', details: { to: p.to, subject: p.subject }, simulated: sent.simulated });
  return { status: 'DONE' };
}

/** Marks campaigns + batch complete and queues the one summary email. */
async function completeBatch(t: Db, batch: Batch, trigger: 'ALL_RESOLVED' | 'DEADLINE') {
  await t.query(`update glowleaf.campaigns set campaign_status = 'COMPLETED', completed_at = $2 where batch_id = $1 and campaign_status <> 'COMPLETED'`, [batch.id, now()]);
  await t.query(`update glowleaf.batches set status = 'COMPLETED', completed_at = $2 where id = $1`, [batch.id, now()]);
  await t.query(`update glowleaf.email_jobs set status = 'CANCELLED', error_message = 'Batch complete', executed_at = $2 where batch_id = $1 and job_type = 'DEADLINE' and status = 'PENDING'`, [batch.id, now()]);
  await enqueueJob(t, { type: 'SUMMARY', key: `batch:${batch.id}:summary`, batchId: batch.id, payload: { trigger } });
  await logEvent(t, { batchId: batch.id, type: 'BATCH_COMPLETED', details: { trigger }, simulated: batch.mode === 'simulation' });
}

/** Called after every finalisation: when nothing is left open, the summary goes out early. */
export async function checkBatchCompletion(t: Db, batchId: string) {
  const [b] = await t.query<Batch>(`select * from glowleaf.batches where id = $1 for update`, [batchId]);
  if (!b || b.status !== 'PROCESSING') return false;
  const [{ open, esc }] = await t.query<{ open: number; esc: number }>(
    `select (select count(*)::int from glowleaf.invitations where batch_id = $1 and final_status is null) open,
            (select count(*)::int from glowleaf.escalations e join glowleaf.invitations i on i.id = e.invitation_id where i.batch_id = $1 and e.escalation_status = 'PENDING') esc`,
    [batchId],
  );
  if (open > 0 || esc > 0) return false;
  await completeBatch(t, b, 'ALL_RESOLVED');
  return true;
}

/** The two-hour deadline: everything still open is accounted for, then the summary goes out. */
export async function finalizeAtDeadline(batchId: string): Promise<Outcome> {
  const d = await db();
  return d.tx(async (t) => {
    const [b] = await t.query<Batch>(`select * from glowleaf.batches where id = $1 for update`, [batchId]);
    if (!b || b.status !== 'PROCESSING') return { status: 'SKIPPED', note: 'Batch not processing' };
    const open = await t.query<{ id: string }>(`select id from glowleaf.invitations where batch_id = $1 and final_status is null order by invite_id`, [batchId]);
    for (const { id } of open) {
      const inv = (await lockInvitation(t, id))!;
      const [{ esc }] = await t.query<{ esc: number }>(`select count(*)::int esc from glowleaf.escalations where invitation_id = $1 and escalation_status = 'PENDING'`, [id]);
      const cancelled = await cancelPendingJobs(t, id, undefined, 'Deadline reached');
      if (esc > 0) {
        await updateInvitation(t, inv, { final_status: 'ESCALATED', next_action: 'Manager decision pending', next_action_at: null }, 'DEADLINE_ESCALATED', { cancelled_jobs: cancelled }, b.mode === 'simulation');
      } else {
        await updateInvitation(t, inv, { current_status: 'FINALIZED', final_status: 'NO_RESPONSE', next_action: null, next_action_at: null }, 'DEADLINE_NO_RESPONSE', {
          last_status: inv.current_status, reminder_count: inv.reminder_count, cancelled_jobs: cancelled,
          note: inv.initial_email_sent_at ? 'No reply received before the deadline.' : 'The invitation email was never delivered.',
        }, b.mode === 'simulation');
      }
    }
    await completeBatch(t, b, 'DEADLINE');
    return { status: 'DONE', note: `${open.length} invitation(s) closed at deadline` };
  });
}

export async function sendSummary(batchId: string): Promise<Outcome> {
  const d = await db();
  const [b] = await d.query<Batch>(`select * from glowleaf.batches where id = $1`, [batchId]);
  if (!b) return { status: 'SKIPPED', note: 'Batch missing' };
  if (b.summary_sent_at) return { status: 'SKIPPED', note: 'Summary already sent' };
  const rows = await d.query<{ invite_id: string; final_status: string | null; agreed_fee: number | null; manager_email: string }>(
    `select invite_id, final_status, agreed_fee, manager_email from glowleaf.invitations where batch_id = $1`, [batchId]);
  if (rows.some((r) => !r.final_status)) return { status: 'SKIPPED', note: 'Some invitations are still open' };
  const s = await getSettings();
  const body = summaryLines(rows.map((r) => ({ invite_id: r.invite_id, status: r.final_status!, agreed_fee: r.agreed_fee }))).join('\n');
  const recipients = [...new Set([...rows.map((r) => r.manager_email), ...(s.manager_email ? [s.manager_email.toLowerCase()] : [])])];
  const [existing] = await d.query<{ id: string; sent_at: Date | null }>(`select id, sent_at from glowleaf.reports where batch_id = $1`, [batchId]);
  if (existing?.sent_at) return { status: 'SKIPPED', note: 'Summary already sent' };
  if (!existing) {
    await d.query(`insert into glowleaf.reports (batch_id, subject, body, recipients, trigger, created_at) values ($1,$2,$3,$4::text[],$5,$6) on conflict (batch_id) do nothing`,
      [batchId, SUMMARY_SUBJECT, body, recipients, 'auto', now()]);
  }
  if (!s.notify_summary) {
    await logEvent(d, { batchId, type: 'SUMMARY_STORED', details: { note: 'Summary email turned off in Settings; report stored only.' } });
    await d.query(`update glowleaf.batches set summary_sent_at = $2 where id = $1`, [batchId, now()]);
    return { status: 'SKIPPED', note: 'Summary emails turned off' };
  }
  const sent = await sendAndRecord(b.mode, { to: recipients, subject: SUMMARY_SUBJECT, body, kind: 'SUMMARY', invitationId: null, batchId, jobKey: `batch:${batchId}:summary` });
  await d.tx(async (t) => {
    await t.query(`update glowleaf.reports set sent_at = $2, message_id = $3, body = $4 where batch_id = $1`, [batchId, now(), sent.messageId, body]);
    await t.query(`update glowleaf.batches set summary_sent_at = $2 where id = $1`, [batchId, now()]);
    await logEvent(t, { batchId, type: 'SUMMARY_SENT', details: { recipients, lines: rows.length }, simulated: sent.simulated });
  });
  return { status: 'DONE' };
}

async function execute(job: EmailJob): Promise<Outcome> {
  switch (job.job_type) {
    case 'INITIAL': return execInitial(job);
    case 'REMINDER': return execReminder(job);
    case 'REPLY': return execReply(job);
    case 'ESCALATION_NOTICE': return execEscalationNotice(job);
    case 'SUMMARY': return sendSummary(job.batch_id!);
    case 'DEADLINE': return finalizeAtDeadline(job.batch_id!);
  }
}

/** Atomically claims one due job (safe with concurrent cron invocations). */
async function claimNext(d: Db, onlyBatch?: string): Promise<EmailJob | null> {
  const [j] = await d.query<EmailJob>(
    `update glowleaf.email_jobs set status = 'RUNNING', locked_at = $1
     where id = (select id from glowleaf.email_jobs where status = 'PENDING' and scheduled_at <= $1 ${onlyBatch ? 'and batch_id = $2' : ''}
                 order by case job_type when 'DEADLINE' then 1 when 'SUMMARY' then 2 else 0 end, scheduled_at limit 1 for update skip locked)
     returning *`,
    onlyBatch ? [now(), onlyBatch] : [now()],
  );
  return j ?? null;
}

export async function runDueJobs(opts: { limit?: number; batchId?: string } = {}) {
  const d = await db();
  const stats = { done: 0, skipped: 0, failed: 0, retried: 0 };
  for (let i = 0; i < (opts.limit ?? 50); i++) {
    const job = await claimNext(d, opts.batchId);
    if (!job) break;
    try {
      const out = await execute(job);
      await d.query(`update glowleaf.email_jobs set status = $2, executed_at = $3, error_message = $4 where id = $1`, [job.id, out.status, now(), out.note ?? null]);
      if (out.status === 'DONE') stats.done++; else stats.skipped++;
    } catch (e) {
      const msg = (e as Error).message?.slice(0, 500) ?? String(e);
      const permanent = (e as { permanent?: boolean }).permanent || !isRetryable(e);
      const attempt = job.retry_count + 1;
      if (!permanent && attempt < MAX_RETRIES) {
        await d.query(`update glowleaf.email_jobs set status = 'PENDING', retry_count = $2, scheduled_at = $3, error_message = $4, locked_at = null where id = $1`,
          [job.id, attempt, addMinutes(now(), BACKOFF_MIN[attempt - 1] ?? 15), msg]);
        stats.retried++;
      } else {
        await d.query(`update glowleaf.email_jobs set status = 'FAILED', retry_count = $2, executed_at = $3, error_message = $4 where id = $1`, [job.id, attempt, now(), msg]);
        stats.failed++;
      }
      await logEvent(d, { invitationId: job.invitation_id, batchId: job.batch_id, type: permanent || attempt >= MAX_RETRIES ? 'JOB_FAILED' : 'JOB_RETRY_SCHEDULED', details: { job_type: job.job_type, attempt, error: msg } });
    }
  }
  return stats;
}

/**
 * Recovery after a crash/restart: jobs left RUNNING are resumed. Simulation jobs are
 * simply retried. A live send may already have reached Gmail, so it is NOT resent
 * automatically (no duplicate emails); it is marked FAILED for the manager to check.
 */
export async function recoverStaleJobs() {
  const d = await db();
  const stale = await d.query<EmailJob & { mode: Mode }>(
    `select j.*, b.mode from glowleaf.email_jobs j left join glowleaf.batches b on b.id = j.batch_id
     where j.status = 'RUNNING' and j.locked_at < $1`, [addMinutes(now(), -STALE_MINUTES)]);
  for (const j of stale) {
    const sendsLiveEmail = j.mode === 'live' && j.job_type !== 'DEADLINE';
    if (sendsLiveEmail) {
      await d.query(`update glowleaf.email_jobs set status = 'FAILED', error_message = 'Interrupted mid-send. Check Gmail Sent before retrying to avoid a duplicate.', executed_at = $2 where id = $1`, [j.id, now()]);
    } else {
      await d.query(`update glowleaf.email_jobs set status = 'PENDING', locked_at = null where id = $1`, [j.id]);
    }
    await logEvent(d, { invitationId: j.invitation_id, batchId: j.batch_id, type: 'JOB_RECOVERED', details: { job_type: j.job_type, action: sendsLiveEmail ? 'marked failed for review' : 'requeued' } });
  }
  return stale.length;
}

export async function retryJob(jobId: string) {
  const d = await db();
  const rows = await d.query(`update glowleaf.email_jobs set status = 'PENDING', scheduled_at = $2, locked_at = null, error_message = null where id = $1 and status = 'FAILED' returning id`, [jobId, now()]);
  return rows.length > 0;
}
