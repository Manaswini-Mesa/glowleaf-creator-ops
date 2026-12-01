import crypto from 'node:crypto';
import { db } from '../db';
import { now } from '../clock';
import { replySubject } from '../email/templates';
import { logEvent } from './core';
import { ingestIncoming, type IngestOutcome } from './inbound';
import { loadInvite, runDueJobs } from './jobs';

export const SCENARIOS = {
  ACCEPT_STANDARD: 'Accept standard fee',
  COUNTER_WITHIN_MAX: 'Request a fee within maximum',
  ABOVE_MAX_THEN_ACCEPT: 'Request above maximum, then accept counteroffer',
  ABOVE_MAX_THEN_REJECT: 'Request above maximum, then reject counteroffer',
  EXCLUSIVITY: 'Ask for exclusivity',
  AD_USAGE: 'Ask for ad usage rights',
  UNCLEAR: 'Send unclear response',
  SILENT: 'Remain silent',
  OPT_OUT: 'Request no further emails',
} as const;
export type Scenario = keyof typeof SCENARIOS;

const round500 = (n: number) => Math.round(n / 500) * 500;
const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export class SimulationError extends Error {}

async function requireSimInvite(invitationId: string) {
  const d = await db();
  const r = await loadInvite(d, invitationId);
  if (!r) throw new SimulationError('Invitation not found.');
  if (r.b_mode !== 'simulation') throw new SimulationError('This invitation belongs to a live campaign; simulated replies are disabled.');
  if (!r.gmail_thread_id) throw new SimulationError('The invitation email has not been sent yet. Run the scheduler first.');
  return r;
}

/** Injects a simulated creator reply through the real inbound pipeline, then runs due jobs. */
export async function simulateReply(invitationId: string, text: string): Promise<IngestOutcome> {
  const r = await requireSimInvite(invitationId);
  const out = await ingestIncoming({
    gmailMessageId: `sim-in-${crypto.randomUUID()}`, threadId: r.gmail_thread_id, rfcMessageId: `<sim-in-${crypto.randomUUID()}@creator.simulation>`,
    from: `${r.c_name} <${r.c_email}>`, to: 'glowleaf (simulation)', subject: replySubject(r.invite_id), body: text, receivedAt: now(), simulated: true,
  });
  await runDueJobs({ batchId: r.batch_id });
  return out;
}

export async function runScenario(invitationId: string, scenario: Scenario) {
  const r = await requireSimInvite(invitationId);
  const std = r.standard_fee_snapshot, max = r.max_fee_snapshot, offer = r.offer_fee;
  const above = round500(max * 1.15) > max ? round500(max * 1.15) : max + 1000;
  let within = round500((std + max) / 2);
  if (within <= std) within = max;
  const steps: string[] = [];
  const say = async (text: string) => { steps.push(text); return simulateReply(invitationId, text); };
  switch (scenario) {
    case 'ACCEPT_STANDARD':
      await say(`Hi team, thanks for thinking of me! Happy to proceed at ${fmt(offer)}. Count me in.`); break;
    case 'COUNTER_WITHIN_MAX':
      if (within === std) { await say(`Happy to proceed at ${fmt(offer)}. Count me in.`); break; }
      await say(`Thanks for reaching out! For ${r.deliverables} my rate is ${fmt(within)}. Would that work for you?`);
      if ((await loadInvite(await db(), invitationId))?.offer_kind === 'AGREED_COUNTER') await say(`Perfect, ${fmt(within)} works for me. Let's do it!`);
      break;
    case 'ABOVE_MAX_THEN_ACCEPT':
    case 'ABOVE_MAX_THEN_REJECT': {
      await say(`Love the product! Given my engagement, my fee for this would be ${fmt(above)}.`);
      const now2 = await loadInvite(await db(), invitationId);
      if (now2?.offer_kind === 'MAX_COUNTER' && !now2.final_status) {
        if (scenario === 'ABOVE_MAX_THEN_ACCEPT') await say(`Okay, ${fmt(max)} works for me. Let's do it.`);
        else await say(`Sorry, I can't go below ${fmt(above)}. I'll pass this time.`);
      }
      break;
    }
    case 'EXCLUSIVITY':
      await say(`Happy to do it at ${fmt(offer)}, but I'd want a 60-day exclusivity arrangement so you don't run the same launch with other creators in my niche.`); break;
    case 'AD_USAGE':
      await say(`${fmt(offer)} is fine for organic posts. If you want to run my reel as a paid ad or whitelist it, I'd need usage rights terms agreed first.`); break;
    case 'UNCLEAR':
      await say(`Hmm, let me think about it. What's the vibe of the campaign?`); break;
    case 'SILENT':
      await logEvent(await db(), { invitationId, batchId: r.batch_id, type: 'SIMULATED_SILENCE', details: { note: 'Creator stays silent. Fast-forward time to see the reminder and deadline.' }, simulated: true });
      break;
    case 'OPT_OUT':
      await say(`Please remove me from your list and don't email me again.`); break;
  }
  return { steps };
}

/** Simulated unknown sender, to exercise the unmatched review queue. */
export async function simulateUnmatched() {
  return ingestIncoming({
    gmailMessageId: `sim-in-${crypto.randomUUID()}`, threadId: `sim-thread-unknown-${crypto.randomUUID()}`, rfcMessageId: null,
    from: 'Unknown Sender <someone.else@example.com>', to: 'glowleaf (simulation)', subject: 'Collab?', body: 'Hi, saw your brand on Instagram. Do you work with creators?',
    receivedAt: now(), simulated: true,
  });
}

/**
 * Simulation-only time travel: moves the batch's clock forward by shifting every
 * pending timer back. Uses the same job runner as production.
 */
export async function fastForward(batchId: string, minutes: number) {
  const d = await db();
  const [b] = await d.query<{ mode: string; status: string }>(`select mode, status from glowleaf.batches where id = $1`, [batchId]);
  if (!b) throw new SimulationError('Upload not found.');
  if (b.mode !== 'simulation') throw new SimulationError('Fast-forward is only available for simulated campaigns.');
  const m = Math.max(1, Math.min(24 * 60, Math.round(minutes)));
  const iv = `${m} minutes`;
  await d.tx(async (t) => {
    await t.query(`update glowleaf.email_jobs set scheduled_at = scheduled_at - $2::interval where batch_id = $1 and status = 'PENDING'`, [batchId, iv]);
    await t.query(`update glowleaf.batches set started_at = started_at - $2::interval, deadline_at = deadline_at - $2::interval where id = $1`, [batchId, iv]);
    await t.query(`update glowleaf.invitations set next_action_at = next_action_at - $2::interval, initial_email_sent_at = initial_email_sent_at - $2::interval where batch_id = $1`, [batchId, iv]);
    await logEvent(t, { batchId, type: 'SIMULATION_FAST_FORWARD', details: { minutes: m }, simulated: true });
  });
  return runDueJobs({ batchId });
}
