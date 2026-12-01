import { db, type Db } from '../db';
import { addMinutes, now } from '../clock';
import { getSettings, effectiveMode } from '../settings';
import { validateWorkbook, type ValidationContext, type ValidationReport } from '../excel/validate';
import type { Batch, Invitation, Mode } from '../types';
import { enqueueJob, logEvent, updateInvitation } from './core';

export async function buildValidationContext(t?: Db): Promise<ValidationContext> {
  const d = t ?? (await db());
  const [inv, camps, sup, cre] = await Promise.all([
    d.query<{ invite_id: string }>(`select invite_id from glowleaf.invitations`),
    d.query<{ n: string; s: string }>(`select lower(campaign_name) n, campaign_status s from glowleaf.campaigns`),
    d.query<{ e: string }>(`select lower(email) e from glowleaf.suppression_list`),
    d.query<{ e: string; c: string }>(`select lower(email) e, creator_id c from glowleaf.creators`),
  ]);
  return {
    today: now().toISOString().slice(0, 10),
    existingInviteIds: new Set(inv.map((r) => r.invite_id.toUpperCase())),
    existingCampaigns: new Map(camps.map((r) => [r.n, r.s])),
    suppressedEmails: new Set(sup.map((r) => r.e)),
    existingCreatorEmails: new Map(cre.map((r) => [r.e, r.c])),
  };
}

/** Validates an upload and records it. Invalid uploads are stored for audit but can never start. */
export async function recordUpload(buf: Buffer, fileName: string): Promise<{ batchId: string; report: ValidationReport }> {
  const d = await db();
  const report = await validateWorkbook(buf, fileName, await buildValidationContext(d));
  const [b] = await d.query<{ id: string }>(
    `insert into glowleaf.batches (file_name, file_size, status, validation, parsed, created_at)
     values ($1, $2, $3, $4::text::jsonb, $5::text::jsonb, $6) returning id`,
    [fileName.slice(0, 200), buf.length, report.ok ? 'VALIDATED' : 'INVALID', JSON.stringify({ ok: report.ok, issues: report.issues, summary: report.summary }),
      report.ok ? JSON.stringify({ creators: report.creators, invitations: report.invitations }) : null, now()],
  );
  await logEvent(d, { batchId: b.id, type: report.ok ? 'UPLOAD_VALIDATED' : 'UPLOAD_REJECTED', details: { fileName, errors: report.issues.filter((i) => i.severity === 'error').length } });
  return { batchId: b.id, report };
}

export class OutreachError extends Error {}

/**
 * Commits a validated upload and queues one initial email per invitation.
 * All-or-nothing: either every invitation is created or none is.
 */
export async function startOutreach(batchId: string, opts: { confirmedRecipients?: string[]; forceSimulation?: boolean } = {}): Promise<{ invitations: number; mode: Mode }> {
  const d = await db();
  const settings = await getSettings();
  const mode = opts.forceSimulation ? 'simulation' : await effectiveMode();
  return d.tx(async (t) => {
    const [batch] = await t.query<Batch>(`select * from glowleaf.batches where id = $1 for update`, [batchId]);
    if (!batch) throw new OutreachError('Upload not found.');
    if (batch.status !== 'VALIDATED') throw new OutreachError(batch.status === 'INVALID' ? 'This upload failed validation. Fix the file and upload it again.' : 'Outreach for this upload has already started.');
    const parsed = batch.parsed as { creators: ValidationReport['creators']; invitations: ValidationReport['invitations'] };
    // Re-check against the database at commit time (another upload may have landed since).
    const ctx = await buildValidationContext(t);
    for (const i of parsed.invitations) {
      if (ctx.existingInviteIds.has(i.invite_id)) throw new OutreachError(`Invitation ${i.invite_id} already exists. Upload the file again to re-validate.`);
      if (ctx.existingCampaigns.has(i.campaign.toLowerCase())) throw new OutreachError(`Campaign "${i.campaign}" has already been processed. Upload again with a new campaign name.`);
    }
    const creatorById = new Map(parsed.creators.map((c) => [c.creator_id, c]));
    if (mode === 'live') {
      const expected = [...new Set(parsed.invitations.map((i) => creatorById.get(i.creator_id)!.email))].filter((e) => !ctx.suppressedEmails.has(e)).sort();
      const confirmed = [...new Set((opts.confirmedRecipients ?? []).map((e) => e.toLowerCase()))].sort();
      if (JSON.stringify(expected) !== JSON.stringify(confirmed)) throw new OutreachError('Live outreach needs the recipient list to be confirmed on the review screen.');
    }

    const creatorUuid = new Map<string, string>();
    for (const c of parsed.creators) {
      const [row] = await t.query<{ id: string }>(
        `insert into glowleaf.creators (creator_id, name, email, niche, standard_fee, max_fee, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $7)
         on conflict (creator_id) do update set name = excluded.name, email = excluded.email, niche = excluded.niche,
           standard_fee = excluded.standard_fee, max_fee = excluded.max_fee, updated_at = excluded.updated_at
         returning id`,
        [c.creator_id, c.name, c.email, c.niche, c.standard_fee, c.max_fee, now()],
      );
      creatorUuid.set(c.creator_id, row.id);
    }
    const campaignId = new Map<string, string>();
    for (const i of parsed.invitations) {
      if (campaignId.has(i.campaign)) continue;
      const [row] = await t.query<{ id: string }>(
        `insert into glowleaf.campaigns (batch_id, campaign_name, product, campaign_status, created_at) values ($1, $2, $3, 'PROCESSING', $4) returning id`,
        [batchId, i.campaign, i.product, now()],
      );
      campaignId.set(i.campaign, row.id);
    }
    const started = now();
    const deadline = addMinutes(started, settings.deadline_minutes);
    await t.query(`update glowleaf.batches set status = 'PROCESSING', mode = $2, started_at = $3, deadline_at = $4 where id = $1`, [batchId, mode, started, deadline]);
    await logEvent(t, { batchId, type: 'OUTREACH_STARTED', details: { mode, invitations: parsed.invitations.length, deadline: deadline.toISOString() }, simulated: mode === 'simulation' });

    for (const i of parsed.invitations) {
      const c = creatorById.get(i.creator_id)!;
      const [inv] = await t.query<Invitation>(
        `insert into glowleaf.invitations (invite_id, batch_id, campaign_id, creator_id, deliverables, post_deadline, manager_email,
           standard_fee_snapshot, max_fee_snapshot, offer_fee, current_status, next_action, next_action_at, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,'VALIDATED','Send invitation',$10,$10,$10) returning *`,
        [i.invite_id, batchId, campaignId.get(i.campaign), creatorUuid.get(i.creator_id), i.deliverables, i.post_deadline, i.manager_email, c.standard_fee, c.max_fee, started],
      );
      await logEvent(t, { invitationId: inv.id, batchId, type: 'INVITATION_CREATED', next: 'VALIDATED', details: { standard_fee: c.standard_fee, max_fee: c.max_fee }, simulated: mode === 'simulation' });
      if (ctx.suppressedEmails.has(c.email)) {
        await updateInvitation(t, inv, { current_status: 'FINALIZED', final_status: 'DECLINED', next_action: null, next_action_at: null }, 'OPTED_OUT_SKIPPED', { reason: 'Creator is on the suppression list; not contacted.' }, mode === 'simulation');
        continue;
      }
      await enqueueJob(t, { type: 'INITIAL', key: `${i.invite_id}:initial`, invitationId: inv.id, batchId, scheduledAt: started });
    }
    await enqueueJob(t, { type: 'DEADLINE', key: `batch:${batchId}:deadline`, batchId, scheduledAt: deadline });
    return { invitations: parsed.invitations.length, mode };
  });
}
