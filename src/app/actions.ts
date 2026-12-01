'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { now } from '@/lib/clock';
import { getSettings, saveSettings } from '@/lib/settings';
import { recordUpload, startOutreach, OutreachError } from '@/lib/workflow/outreach';
import { checkBatchCompletion, retryJob, runDueJobs } from '@/lib/workflow/jobs';
import { tick } from '@/lib/workflow/tick';
import { resolveEscalation, EscalationError } from '@/lib/workflow/escalations';
import { fastForward, runScenario, simulateReply, simulateUnmatched, SCENARIOS, SimulationError, type Scenario } from '@/lib/workflow/simulation';
import { disconnectGmail, gmailConnection } from '@/lib/email/gmail';
import { buildWorkbook, demoRoster } from '@/lib/excel/sample';
import { logEvent } from '@/lib/workflow/core';
import { createSession, SESSION_COOKIE } from '@/lib/session';
import { rateLimit } from '@/lib/ratelimit';
import { authMode, demoCredentials, DEMO_PREFIX, isAllowedManager, isDemoViewer, supabaseSignIn, supabaseSignUp } from '@/lib/auth';
import type { ManagerDecision } from '@/lib/types';

export type ActionResult = { ok: boolean; message?: string; error?: string };
const fail = (e: unknown): ActionResult => {
  const known = e instanceof OutreachError || e instanceof EscalationError || e instanceof SimulationError || e instanceof z.ZodError;
  console.error(e);
  return { ok: false, error: known ? (e instanceof z.ZodError ? e.issues.map((i) => i.message).join('; ') : (e as Error).message) : `Something went wrong: ${(e as Error).message}` };
};
const refresh = () => revalidatePath('/', 'layout');
const DEMO_DENIED: ActionResult = { ok: false, error: 'The demo account is simulation-only and cannot do this. Sign in as the Glowleaf manager.' };
/** True when a demo viewer is trying to act on a live (real-email) batch. */
async function demoTouchesLive(sql: string, id: string) {
  if (!(await isDemoViewer())) return false;
  const d = await db();
  const [r] = await d.query<{ mode: string }>(sql, [id]);
  return r?.mode !== 'simulation';
}

export async function startOutreachAction(batchId: string, confirmedRecipients: string[]): Promise<ActionResult> {
  try {
    const r = await startOutreach(batchId, { confirmedRecipients, forceSimulation: await isDemoViewer() });
    const d = await db();
    await d.tx((t) => checkBatchCompletion(t, batchId));
    await runDueJobs({ batchId });
    refresh();
    return { ok: true, message: `Outreach started for ${r.invitations} invitation(s) in ${r.mode} mode.` };
  } catch (e) { return fail(e); }
}

export async function loadSampleAction(): Promise<void> {
  const d = await db();
  const s = await getSettings();
  const [{ n }] = await d.query<{ n: number }>(`select coalesce(max(nullif(regexp_replace(invite_id, '\\D', '', 'g'), '')::int), 0)::int n from glowleaf.invitations`);
  const [{ k }] = await d.query<{ k: number }>(`select count(*)::int k from glowleaf.batches where file_name like 'Glowleaf_Demo_%'`);
  const stamp = now().toISOString().slice(0, 10);
  const deadline = new Date(now().getTime() + 14 * 86400_000).toISOString().slice(0, 10);
  const { creators, invitations } = demoRoster({ campaign: `Glow Serum Launch (demo ${stamp} #${k + 1})`, startInvite: n + 1, creatorPrefix: 'D', deadline, managerEmail: s.manager_email || 'manager@example.com' });
  const buf = await buildWorkbook(creators, invitations);
  const { batchId } = await recordUpload(buf, `Glowleaf_Demo_${stamp}_${k + 1}.xlsx`);
  redirect(`/upload?batch=${batchId}`);
}

export async function tickAction(): Promise<ActionResult> {
  try {
    const r = await tick();
    refresh();
    return { ok: true, message: `Scheduler ran: ${r.jobs.done} job(s) done, ${r.jobs.skipped} skipped, ${r.jobs.failed} failed${r.gmail.polled ? `, ${r.gmail.ingested} new email(s)` : ''}.` };
  } catch (e) { return fail(e); }
}

export async function scenarioAction(invitationId: string, scenario: string): Promise<ActionResult> {
  try {
    if (!(scenario in SCENARIOS)) throw new SimulationError('Unknown scenario');
    const r = await runScenario(invitationId, scenario as Scenario);
    refresh();
    return { ok: true, message: r.steps.length ? `Simulated ${r.steps.length} creator message(s).` : 'Creator stays silent. Fast-forward time to see the reminder and deadline.' };
  } catch (e) { return fail(e); }
}

export async function customReplyAction(invitationId: string, text: string): Promise<ActionResult> {
  try {
    const body = z.string().trim().min(1, 'Write a message').max(5000).parse(text);
    const out = await simulateReply(invitationId, body);
    refresh();
    return { ok: true, message: `Reply ${out.status}${'decision' in out ? `: ${out.decision}` : ''}.` };
  } catch (e) { return fail(e); }
}

export async function unmatchedAction(): Promise<ActionResult> {
  try { await simulateUnmatched(); refresh(); return { ok: true, message: 'Unmatched email added to the review queue.' }; } catch (e) { return fail(e); }
}

export async function fastForwardAction(batchId: string, minutes: number): Promise<ActionResult> {
  try {
    const r = await fastForward(batchId, minutes);
    refresh();
    return { ok: true, message: `Moved ${minutes} minutes forward. ${r.done} job(s) ran.` };
  } catch (e) { return fail(e); }
}

export async function resolveEscalationAction(escalationId: string, decision: ManagerDecision, fee: number | null, notes: string): Promise<ActionResult> {
  try {
    if (await demoTouchesLive(`select b.mode from glowleaf.escalations e join glowleaf.invitations i on i.id = e.invitation_id join glowleaf.batches b on b.id = i.batch_id where e.id = $1`, escalationId)) return DEMO_DENIED;
    const r = await resolveEscalation({ escalationId, decision, fee, notes });
    await runDueJobs();
    refresh();
    return { ok: true, message: r.emailed ? 'Decision recorded and the creator has been emailed.' : 'Decision recorded.' };
  } catch (e) { return fail(e); }
}

const CreatorSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  niche: z.string().trim().max(100).optional(),
  standard_fee: z.coerce.number().positive('Standard fee must be positive'),
  max_fee: z.coerce.number().positive('Maximum fee must be positive'),
}).refine((c) => c.max_fee >= c.standard_fee, { message: 'Maximum fee must be at least the standard fee' });

export async function updateCreatorAction(input: Record<string, string>): Promise<ActionResult> {
  try {
    if (await isDemoViewer()) return DEMO_DENIED;
    const c = CreatorSchema.parse(input);
    const d = await db();
    // Roster edits never touch invitation fee snapshots.
    await d.query(`update glowleaf.creators set name = $2, email = $3, niche = $4, standard_fee = $5, max_fee = $6, updated_at = $7 where id = $1`,
      [c.id, c.name, c.email, c.niche || null, c.standard_fee, c.max_fee, now()]);
    await logEvent(d, { type: 'CREATOR_UPDATED', details: { creator: c.id, standard_fee: c.standard_fee, max_fee: c.max_fee } });
    refresh();
    return { ok: true, message: 'Creator saved. Existing invitations keep their original fees.' };
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return { ok: false, error: 'Another creator already uses that email.' };
    return fail(e);
  }
}

export async function updateCampaignProductAction(campaignId: string, product: string): Promise<ActionResult> {
  try {
    const d = await db();
    await d.query(`update glowleaf.campaigns set product = $2 where id = $1`, [campaignId, product.trim().slice(0, 200) || null]);
    refresh();
    return { ok: true, message: 'Saved.' };
  } catch (e) { return fail(e); }
}

export async function saveSettingsAction(input: Record<string, string | boolean>): Promise<ActionResult> {
  try {
    if (await isDemoViewer()) return DEMO_DENIED;
    await saveSettings({
      reminder_minutes: Number(input.reminder_minutes), deadline_minutes: Number(input.deadline_minutes),
      max_clarifications: Number(input.max_clarifications), max_reminders: Number(input.max_reminders),
      max_negotiation_rounds: Number(input.max_negotiation_rounds), email_signature: String(input.email_signature ?? ''),
      manager_email: String(input.manager_email ?? '').trim(), notify_escalations: input.notify_escalations === true, notify_summary: input.notify_summary === true,
    });
    refresh();
    return { ok: true, message: 'Settings saved. New timings apply to campaigns started from now on.' };
  } catch (e) { return fail(e); }
}

export async function setModeAction(mode: 'simulation' | 'live', confirmation: string): Promise<ActionResult> {
  try {
    if (await isDemoViewer()) return DEMO_DENIED;
    if (mode === 'live') {
      if (!env.emailModeAllowsLive() || env.simulationForced()) return { ok: false, error: 'Live mode is locked. Set EMAIL_MODE=live and SIMULATION_MODE=false in the server environment first.' };
      if (!env.geminiKey()) return { ok: false, error: 'Live mode needs GEMINI_API_KEY.' };
      if (!env.databaseUrl()) return { ok: false, error: 'Live mode needs the Supabase DATABASE_URL.' };
      const g = await gmailConnection();
      if (!g.connected) return { ok: false, error: 'Connect the Gmail sending mailbox first.' };
      if (confirmation.trim() !== 'ENABLE LIVE') return { ok: false, error: 'Type ENABLE LIVE to confirm.' };
      await saveSettings({ mode: 'live', live_confirmed_at: new Date().toISOString() });
    } else {
      await saveSettings({ mode: 'simulation' });
    }
    const d = await db();
    await logEvent(d, { type: 'MODE_CHANGED', details: { mode } });
    refresh();
    return { ok: true, message: mode === 'live' ? 'Live mode on. New campaigns will send real emails after you confirm recipients.' : 'Simulation mode on.' };
  } catch (e) { return fail(e); }
}

export async function disconnectGmailAction(): Promise<ActionResult> {
  try { if (await isDemoViewer()) return DEMO_DENIED; await disconnectGmail(); await saveSettings({ mode: 'simulation' }); refresh(); return { ok: true, message: 'Gmail disconnected; switched to simulation.' }; } catch (e) { return fail(e); }
}

export async function resolveMessageAction(messageId: string): Promise<ActionResult> {
  try {
    const d = await db();
    await d.query(`update glowleaf.messages set processing_status = 'RESOLVED' where id = $1 and processing_status in ('UNMATCHED','LATE_REVIEW','HELD_FOR_MANAGER')`, [messageId]);
    await logEvent(d, { type: 'REVIEW_ITEM_RESOLVED', details: { messageId } });
    refresh();
    return { ok: true, message: 'Marked as reviewed.' };
  } catch (e) { return fail(e); }
}

export async function retryJobAction(jobId: string): Promise<ActionResult> {
  try {
    if (await demoTouchesLive(`select coalesce(b.mode, 'live') mode from glowleaf.email_jobs j left join glowleaf.batches b on b.id = j.batch_id where j.id = $1`, jobId)) return DEMO_DENIED;
    const ok = await retryJob(jobId);
    if (ok) await runDueJobs();
    refresh();
    return ok ? { ok: true, message: 'Retried.' } : { ok: false, error: 'Job is not in a failed state.' };
  } catch (e) { return fail(e); }
}

async function startSession(subject: string, next: string): Promise<never> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await createSession(env.sessionSecret(), subject), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 7 * 86400 });
  redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/');
}

export async function loginAction(email: string, password: string, next: string): Promise<ActionResult> {
  const mode = authMode();
  if (mode === 'open') redirect('/');
  const rl = await rateLimit('login', 10, 300);
  if (!rl.ok) return { ok: false, error: 'Too many attempts. Try again in a few minutes.' };
  const demo = demoCredentials();
  if (demo && email.trim().toLowerCase() === demo.email) {
    if (password !== demo.password) return { ok: false, error: 'Incorrect email or password.' };
    await logEvent(await db(), { type: 'DEMO_SIGNED_IN', details: {} });
    return startSession(DEMO_PREFIX + demo.email, next);
  }
  if (mode === 'supabase') {
    const e = email.trim().toLowerCase();
    if (!isAllowedManager(e)) return { ok: false, error: 'This email is not on the Glowleaf manager list.' };
    const r = await supabaseSignIn(e, password);
    if (!r.ok) return { ok: false, error: r.error };
    await logEvent(await db(), { type: 'MANAGER_SIGNED_IN', details: { email: e } });
    return startSession(e, next);
  }
  if (password !== env.managerPassword()) return { ok: false, error: 'Incorrect password.' };
  return startSession('manager', next);
}

export async function signupAction(email: string, password: string): Promise<ActionResult> {
  if (authMode() !== 'supabase') return { ok: false, error: 'Account creation is not enabled.' };
  const rl = await rateLimit('signup', 5, 600);
  if (!rl.ok) return { ok: false, error: 'Too many attempts. Try again later.' };
  const e = email.trim().toLowerCase();
  if (!isAllowedManager(e)) return { ok: false, error: 'Only emails on the Glowleaf manager list can create an account.' };
  if (password.length < 8) return { ok: false, error: 'Use at least 8 characters.' };
  const r = await supabaseSignUp(e, password);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: r.session ? 'Account created. You can sign in now.' : 'Account created. Confirm it from the email Supabase just sent, then sign in.' };
}


export async function logoutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}
