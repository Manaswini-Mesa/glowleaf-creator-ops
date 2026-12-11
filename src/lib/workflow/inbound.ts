import { db, type Db } from '../db';
import { env } from '../env';
import { now } from '../clock';
import { getSettings } from '../settings';
import { interpretReply } from '../ai/interpret';
import { decide, type Decision } from '../negotiation/engine';
import { addressOf, type IncomingEmail } from '../email/gmail';
import {
  agreeCounterEmail, clarificationEmail, confirmationEmail, declineAboveMaxEmail, escalationEmail, maxCounterEmail,
  rejectionAckEmail, unclearCloseEmail,
} from '../email/templates';
import type { Invitation } from '../types';
import { cancelPendingJobs, enqueueJob, lockInvitation, logEvent, updateInvitation } from './core';
import { checkBatchCompletion, loadInvite, templateOf, type LoadedInvite } from './jobs';

export type IngestOutcome =
  | { status: 'duplicate' | 'ignored' }
  | { status: 'unmatched' | 'late' | 'held'; messageId: string; invitationId?: string; reason: string }
  | { status: 'processed'; messageId: string; invitationId: string; decision: Decision['kind'] }
  | { status: 'deferred'; messageId: string; invitationId: string; reason: string };

/** Temporary AI failures are retried this many times (once per scheduler minute, backing off) before escalating. */
export const MAX_AI_ATTEMPTS = 6;

/**
 * Entry point for every incoming creator email, real (Gmail poll) or simulated.
 * Never processes the same Gmail message twice; never guesses which invitation an email belongs to.
 */
export async function ingestIncoming(email: IncomingEmail): Promise<IngestOutcome> {
  const d = await db();
  const from = addressOf(email.from);
  const ours = env.gmailSender().toLowerCase();
  const isOurs = !!ours && from === ours;

  const inserted = await d.query<{ id: string }>(
    `insert into glowleaf.messages (gmail_message_id, gmail_thread_id, rfc_message_id, direction, kind, sender, recipient, subject, body, simulated, received_at, processing_status, created_at)
     values ($1,$2,$3,'INBOUND','CREATOR_REPLY',$4,$5,$6,$7,$8,$9,$10,$11)
     on conflict (gmail_message_id) do nothing returning id`,
    [email.gmailMessageId, email.threadId, email.rfcMessageId, from, email.to.slice(0, 500), email.subject.slice(0, 500), email.body.slice(0, 20000), email.simulated, email.receivedAt, isOurs ? 'IGNORED' : 'NEW', now()],
  );
  if (!inserted.length) return { status: 'duplicate' };
  if (isOurs) return { status: 'ignored' };
  const messageId = inserted[0].id;

  // 1) Gmail thread → invitation, and the sender must be that invitation's creator.
  let inv: (Invitation & { c_email: string }) | null = null;
  let reason = '';
  if (email.threadId) {
    const [r] = await d.query<Invitation & { c_email: string }>(
      `select i.*, c.email c_email from glowleaf.invitations i join glowleaf.creators c on c.id = i.creator_id where i.gmail_thread_id = $1`, [email.threadId]);
    if (r && r.c_email.toLowerCase() === from) inv = r;
    else if (r) reason = `Thread belongs to ${r.invite_id}, but the sender ${from} is not that creator.`;
  }
  // 2) Invitation ID in the subject, again only if the sender is the creator.
  if (!inv && !reason) {
    const id = email.subject.match(/\[([A-Za-z0-9_-]+)\]/)?.[1]?.toUpperCase();
    if (id) {
      const [r] = await d.query<Invitation & { c_email: string }>(
        `select i.*, c.email c_email from glowleaf.invitations i join glowleaf.creators c on c.id = i.creator_id where i.invite_id = $1`, [id]);
      if (r && r.c_email.toLowerCase() === from) inv = r;
      else reason = r ? `Subject mentions ${id}, but the sender ${from} is not that creator.` : `Subject mentions ${id}, which does not exist.`;
    } else reason = 'No matching Gmail thread and no invitation ID in the subject.';
  }
  if (!inv) {
    await d.query(`update glowleaf.messages set processing_status = 'UNMATCHED', decision = $2 where id = $1`, [messageId, reason]);
    await logEvent(d, { type: 'UNMATCHED_EMAIL', details: { messageId, from, subject: email.subject, reason }, simulated: email.simulated });
    return { status: 'unmatched', messageId, reason };
  }
  await d.query(`update glowleaf.messages set invitation_id = $2, batch_id = $3 where id = $1`, [messageId, inv.id, inv.batch_id]);

  const [{ bstatus }] = await d.query<{ bstatus: string }>(`select status bstatus from glowleaf.batches where id = $1`, [inv.batch_id]);
  if (inv.final_status || bstatus !== 'PROCESSING') {
    const why = `Reply arrived after the invitation was closed (${inv.final_status ?? bstatus}). Automated outreach is not restarted.`;
    await d.query(`update glowleaf.messages set processing_status = 'LATE_REVIEW', decision = $2 where id = $1`, [messageId, why]);
    await d.query(`update glowleaf.invitations set last_response_at = $2 where id = $1`, [inv.id, now()]);
    await logEvent(d, { invitationId: inv.id, batchId: inv.batch_id, type: 'LATE_RESPONSE', details: { messageId }, simulated: email.simulated });
    return { status: 'late', messageId, invitationId: inv.id, reason: why };
  }
  if (inv.current_status === 'MANAGER_REVIEW') {
    const why = 'Escalation pending: held for the manager. No automated reply.';
    await d.query(`update glowleaf.messages set processing_status = 'HELD_FOR_MANAGER', decision = $2 where id = $1`, [messageId, why]);
    await d.query(`update glowleaf.invitations set last_response_at = $2 where id = $1`, [inv.id, now()]);
    await logEvent(d, { invitationId: inv.id, batchId: inv.batch_id, type: 'REPLY_HELD_FOR_MANAGER', details: { messageId }, simulated: email.simulated });
    return { status: 'held', messageId, invitationId: inv.id, reason: why };
  }
  return processReply(messageId, inv.id, email.body, email.simulated);
}

async function processReply(messageId: string, invitationId: string, body: string, simulated: boolean): Promise<IngestOutcome> {
  const d = await db();
  const s = await getSettings();
  const r = (await loadInvite(d, invitationId))!;
  const [lastOut] = await d.query<{ body: string }>(
    `select body from glowleaf.messages where invitation_id = $1 and direction = 'OUTBOUND' and kind <> 'ESCALATION' order by created_at desc limit 1`, [invitationId]);

  // AI call happens outside the transaction (it can take seconds).
  const interp = await interpretReply(body, {
    creatorName: r.c_name, campaign: r.campaign_name, deliverables: r.deliverables, currentOfferFee: r.offer_fee, offerKind: r.offer_kind,
    lastBrandMessage: lastOut?.body ?? null, approvedConditions: r.approved_conditions,
  }, { allowHeuristic: r.b_mode === 'simulation' });

  if (!interp.ok && interp.transient) {
    const [m] = await d.query<{ ai_attempts: number }>(
      `update glowleaf.messages set ai_attempts = ai_attempts + 1, ai_error = $2, processing_status = 'NEW' where id = $1 returning ai_attempts`,
      [messageId, interp.error]);
    if (m.ai_attempts < MAX_AI_ATTEMPTS) {
      await logEvent(d, { invitationId, batchId: r.batch_id, type: 'REPLY_AI_DEFERRED', details: { messageId, attempt: m.ai_attempts, error: interp.error }, simulated });
      return { status: 'deferred', messageId, invitationId, reason: `AI temporarily unavailable (${interp.error}); will retry` };
    }
  }

  return d.tx(async (t) => {
    const inv = (await lockInvitation(t, invitationId))!;
    if (inv.final_status || inv.current_status === 'MANAGER_REVIEW') {
      await t.query(`update glowleaf.messages set processing_status = 'HELD_FOR_MANAGER', decision = 'State changed while reading; held for review' where id = $1`, [messageId]);
      return { status: 'held', messageId, invitationId, reason: 'State changed during processing' } as IngestOutcome;
    }
    const decision = decide({
      standardFee: inv.standard_fee_snapshot, maxFee: inv.max_fee_snapshot, offerFee: inv.offer_fee, offerKind: inv.offer_kind,
      maxCounterSent: inv.max_counter_sent, clarificationCount: inv.clarification_count, maxClarifications: s.max_clarifications,
      negotiationAttempts: inv.negotiation_attempt_count, maxRounds: s.max_negotiation_rounds, approvedConditions: inv.approved_conditions,
    }, interp.ok ? interp.result : null);

    await t.query(
      `update glowleaf.messages set processing_status = 'PROCESSED', ai_source = $2, ai_result = $3::text::jsonb, ai_error = $4, decision = $5 where id = $1`,
      [messageId, interp.model ? `${interp.source}:${interp.model}` : interp.source, interp.ok ? JSON.stringify({ ...interp.result, warnings: interp.warnings }) : null, interp.ok ? null : interp.error,
        `${decision.kind} (rule ${decision.rule}): ${decision.explanation}`],
    );
    await logEvent(t, { invitationId, batchId: inv.batch_id, type: 'REPLY_INTERPRETED', details: {
      messageId, source: interp.source, ok: interp.ok, intent: interp.ok ? interp.result.intent : null, error: interp.ok ? null : interp.error, decision: decision.kind, rule: decision.rule,
    }, simulated });
    await cancelPendingJobs(t, invitationId, ['REMINDER'], 'Creator replied');
    inv.last_response_at = now();
    await t.query(`update glowleaf.invitations set last_response_at = $2, last_communication_at = $2 where id = $1`, [invitationId, now()]);

    await applyDecision(t, inv, r, decision, messageId, body, simulated, s.email_signature);
    await checkBatchCompletion(t, inv.batch_id);
    return { status: 'processed', messageId, invitationId, decision: decision.kind } as IngestOutcome;
  });
}

async function negotiationLog(t: Db, inv: Invitation, messageId: string, x: { requested?: number | null; counter?: number | null; agreed?: number | null; decision: string; explanation: string }) {
  await t.query(
    `insert into glowleaf.negotiation_logs (invitation_id, message_id, original_fee, requested_fee, counteroffer_fee, agreed_fee, decision, explanation, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [inv.id, messageId, inv.standard_fee_snapshot, x.requested ?? null, x.counter ?? null, x.agreed ?? null, x.decision, x.explanation, now()],
  );
}

async function queueReply(t: Db, inv: Invitation, to: string, mail: { subject: string; body: string }, kind: string, messageId: string) {
  await enqueueJob(t, { type: 'REPLY', key: `${inv.invite_id}:reply:${messageId}:${kind}`, invitationId: inv.id, batchId: inv.batch_id, payload: { to, ...mail, kind } });
}

async function applyDecision(t: Db, inv: Invitation, r: LoadedInvite, dcs: Decision, messageId: string, body: string, sim: boolean, sig: string) {
  const tpl = templateOf(r);
  const deadline = r.b_deadline;
  switch (dcs.kind) {
    case 'CONFIRM': {
      await updateInvitation(t, inv, { agreed_fee: dcs.agreedFee, current_status: 'FINALIZED', final_status: 'CONFIRMED', next_action: null, next_action_at: null },
        'CONFIRMED', { rule: dcs.rule, agreed_fee: dcs.agreedFee }, sim);
      await negotiationLog(t, inv, messageId, { agreed: dcs.agreedFee, decision: 'CONFIRMED', explanation: dcs.explanation });
      await queueReply(t, inv, r.c_email, confirmationEmail(tpl, dcs.agreedFee, sig), 'CONFIRMATION', messageId);
      return;
    }
    case 'AGREE_COUNTER': {
      await updateInvitation(t, inv, {
        offer_fee: dcs.fee, offer_kind: 'AGREED_COUNTER', proposed_fee: dcs.requestedFee, negotiation_attempt_count: inv.negotiation_attempt_count + 1,
        current_status: 'NEGOTIATING', next_action: 'Awaiting creator confirmation of fee', next_action_at: deadline,
      }, 'COUNTEROFFER_AGREED_PENDING_CONFIRMATION', { rule: 'B', fee: dcs.fee }, sim);
      await negotiationLog(t, inv, messageId, { requested: dcs.requestedFee, counter: dcs.fee, decision: 'AGREE_PENDING_CONFIRMATION', explanation: dcs.explanation });
      await queueReply(t, inv, r.c_email, agreeCounterEmail(tpl, dcs.fee, sig), 'AGREE_COUNTER', messageId);
      return;
    }
    case 'MAX_COUNTER': {
      await updateInvitation(t, inv, {
        offer_fee: dcs.fee, offer_kind: 'MAX_COUNTER', proposed_fee: dcs.requestedFee, max_counter_sent: true,
        negotiation_attempt_count: inv.negotiation_attempt_count + 1, current_status: 'NEGOTIATING',
        next_action: 'Awaiting reply to maximum counteroffer', next_action_at: deadline,
      }, 'MAX_COUNTEROFFER_SENT', { rule: 'C', requested: dcs.requestedFee, counter: dcs.fee }, sim);
      await negotiationLog(t, inv, messageId, { requested: dcs.requestedFee, counter: dcs.fee, decision: 'COUNTER_AT_MAX', explanation: dcs.explanation });
      await queueReply(t, inv, r.c_email, maxCounterEmail(tpl, dcs.fee, sig), 'MAX_COUNTER', messageId);
      return;
    }
    case 'DECLINE': {
      await updateInvitation(t, inv, { proposed_fee: dcs.requestedFee ?? inv.proposed_fee, current_status: 'FINALIZED', final_status: 'DECLINED', next_action: null, next_action_at: null },
        'DECLINED', { rule: dcs.rule, reason: dcs.reason }, sim);
      await cancelPendingJobs(t, inv.id, undefined, 'Declined');
      await negotiationLog(t, inv, messageId, { requested: dcs.requestedFee, decision: `DECLINED_${dcs.reason}`, explanation: dcs.explanation });
      const mail = dcs.reason === 'ABOVE_MAX_AFTER_COUNTER' ? declineAboveMaxEmail(tpl, sig) : dcs.reason === 'REJECTED' && inv.offer_kind === 'MAX_COUNTER' ? declineAboveMaxEmail(tpl, sig)
        : dcs.reason === 'REJECTED' ? rejectionAckEmail(tpl, sig) : unclearCloseEmail(tpl, sig);
      await queueReply(t, inv, r.c_email, mail, 'DECLINE_ACK', messageId);
      return;
    }
    case 'CLARIFY': {
      await updateInvitation(t, inv, { clarification_count: inv.clarification_count + 1, current_status: 'CLARIFICATION_SENT', next_action: 'Awaiting clarified reply', next_action_at: deadline },
        'CLARIFICATION_REQUESTED', { rule: 'I' }, sim);
      await queueReply(t, inv, r.c_email, clarificationEmail(tpl, inv.offer_fee, sig), 'CLARIFICATION', messageId);
      return;
    }
    case 'ESCALATE': {
      await updateInvitation(t, inv, { proposed_fee: dcs.proposedFee ?? inv.proposed_fee, current_status: 'MANAGER_REVIEW', next_action: 'Manager decision required', next_action_at: null },
        'ESCALATED', { rule: dcs.rule, type: dcs.type, conditions: dcs.conditions }, sim);
      await cancelPendingJobs(t, inv.id, ['REMINDER'], 'Escalated');
      const [esc] = await t.query<{ id: string }>(
        `insert into glowleaf.escalations (invitation_id, message_id, escalation_type, reason, requested_conditions, proposed_fee, creator_message, manager_email, created_at)
         values ($1,$2,$3,$4,$5::text[],$6,$7,$8,$9) returning id`,
        [inv.id, messageId, dcs.type, dcs.explanation, dcs.conditions, dcs.proposedFee, body.slice(0, 10000), inv.manager_email, now()],
      );
      if (dcs.type === 'LOWER_FEE') await negotiationLog(t, inv, messageId, { requested: dcs.proposedFee, decision: 'ESCALATED_LOWER_FEE', explanation: dcs.explanation });
      const mail = escalationEmail({
        invite_id: inv.invite_id, creatorName: r.c_name, creatorEmail: r.c_email, campaign: r.campaign_name, standardFee: inv.standard_fee_snapshot,
        maxFee: inv.max_fee_snapshot, proposedFee: dcs.proposedFee, conditions: dcs.conditions, creatorMessage: body, reason: dcs.explanation,
        reviewUrl: `${env.appUrl()}/escalations?id=${esc.id}`,
      });
      await enqueueJob(t, { type: 'ESCALATION_NOTICE', key: `${inv.invite_id}:escalation:${esc.id}`, invitationId: inv.id, batchId: inv.batch_id, payload: { to: [inv.manager_email], ...mail } });
      return;
    }
    case 'OPT_OUT':
      await applyOptOut(t, inv, r.c_email, r.c_creator_id, sim);
      return;
  }
}

/** Rule J: permanent suppression; every open invitation for this creator is closed and its jobs cancelled. */
export async function applyOptOut(t: Db, inv: Invitation, email: string, creatorCode: string, sim: boolean) {
  await t.query(`insert into glowleaf.suppression_list (email, creator_id, reason, created_at) values (lower($1), $2, 'Creator asked not to be emailed again', $3) on conflict do nothing`, [email, creatorCode, now()]);
  await t.query(`update glowleaf.creators set opted_out = true, updated_at = $2 where id = $1`, [inv.creator_id, now()]);
  await logEvent(t, { invitationId: inv.id, batchId: inv.batch_id, type: 'OPT_OUT_RECORDED', details: { email }, simulated: sim });
  const open = await t.query<{ id: string; batch_id: string }>(`select id, batch_id from glowleaf.invitations where creator_id = $1 and final_status is null`, [inv.creator_id]);
  const batches = new Set<string>();
  for (const o of open) {
    const x = (await lockInvitation(t, o.id))!;
    const n = await cancelPendingJobs(t, o.id, undefined, 'Creator opted out');
    await t.query(`update glowleaf.email_jobs set status = 'CANCELLED', error_message = 'Creator opted out' where invitation_id = $1 and status = 'PENDING'`, [o.id]);
    await updateInvitation(t, x, { current_status: 'FINALIZED', final_status: 'DECLINED', next_action: null, next_action_at: null }, 'OPTED_OUT', { cancelled_jobs: n }, sim);
    batches.add(o.batch_id);
  }
  for (const b of batches) if (b !== inv.batch_id) await checkBatchCompletion(t, b);
}

/**
 * Re-reads creator replies whose AI interpretation failed temporarily (quota/overload).
 * Backs off: attempt n waits about 2^n minutes. Runs on every scheduler pass.
 */
export async function retryDeferredReplies(limit = 5) {
  const d = await db();
  const rows = await d.query<{ id: string; invitation_id: string; body: string; simulated: boolean }>(
    `select m.id, m.invitation_id, m.body, m.simulated from glowleaf.messages m
     join glowleaf.invitations i on i.id = m.invitation_id
     where m.direction = 'INBOUND' and m.processing_status = 'NEW' and m.ai_attempts > 0
       and i.final_status is null and i.current_status <> 'MANAGER_REVIEW'
       and m.created_at < $1::timestamptz - make_interval(mins => least(30, power(2, m.ai_attempts)::int))
     order by m.created_at limit $2`, [now(), limit]);
  let done = 0;
  for (const m of rows) {
    const out = await processReply(m.id, m.invitation_id, m.body, m.simulated);
    if (out.status !== 'deferred') done++;
  }
  return { retried: rows.length, resolved: done };
}
