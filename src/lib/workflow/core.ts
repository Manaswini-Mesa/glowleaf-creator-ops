import type { Db } from '../db';
import { now } from '../clock';
import type { FinalStatus, Invitation, InternalStatus, JobType } from '../types';

/** Every status change and decision is written to workflow_events (audit trail). */
export async function logEvent(
  t: Db,
  e: { invitationId?: string | null; batchId?: string | null; type: string; prev?: string | null; next?: string | null; details?: Record<string, unknown>; simulated?: boolean },
) {
  await t.query(
    `insert into glowleaf.workflow_events (invitation_id, batch_id, event_type, previous_status, new_status, details, simulated, created_at)
     values ($1, $2, $3, $4, $5, $6::text::jsonb, $7, $8)`,
    [e.invitationId ?? null, e.batchId ?? null, e.type, e.prev ?? null, e.next ?? null, JSON.stringify(e.details ?? {}), e.simulated ?? false, now()],
  );
}

export const displayStatus = (i: Pick<Invitation, 'current_status' | 'final_status'>) => i.final_status ?? i.current_status;

type Patch = Partial<Omit<Invitation, 'id' | 'invite_id' | 'batch_id' | 'campaign_id' | 'creator_id' | 'created_at'>>;

/** Updates an invitation and records the status transition. */
export async function updateInvitation(t: Db, inv: Invitation, patch: Patch, eventType: string, details: Record<string, unknown> = {}, simulated = false) {
  const keys = Object.keys(patch) as (keyof Patch)[];
  if (keys.length) {
    const sets = keys.map((k, i) => `${k} = $${i + 2}${k === 'approved_conditions' ? '::text[]' : ''}`);
    await t.query(`update glowleaf.invitations set ${sets.join(', ')}, updated_at = $${keys.length + 2} where id = $1`, [
      inv.id, ...keys.map((k) => patch[k] as unknown), now(),
    ]);
  }
  const prev = displayStatus(inv);
  const next = displayStatus({ current_status: (patch.current_status ?? inv.current_status) as InternalStatus, final_status: (patch.final_status === undefined ? inv.final_status : patch.final_status) as FinalStatus | null });
  await logEvent(t, { invitationId: inv.id, batchId: inv.batch_id, type: eventType, prev, next, details, simulated });
  Object.assign(inv, patch);
}

export async function lockInvitation(t: Db, id: string): Promise<Invitation | null> {
  const [r] = await t.query<Invitation>(`select * from glowleaf.invitations where id = $1 for update`, [id]);
  return r ?? null;
}

export async function enqueueJob(
  t: Db,
  j: { type: JobType; key: string; invitationId?: string | null; batchId?: string | null; scheduledAt?: Date; payload?: Record<string, unknown> },
): Promise<boolean> {
  const rows = await t.query(
    `insert into glowleaf.email_jobs (invitation_id, batch_id, job_type, payload, scheduled_at, idempotency_key, created_at)
     values ($1, $2, $3, $4::text::jsonb, $5, $6, $7)
     on conflict (idempotency_key) do nothing returning id`,
    [j.invitationId ?? null, j.batchId ?? null, j.type, JSON.stringify(j.payload ?? {}), j.scheduledAt ?? now(), j.key, now()],
  );
  return rows.length > 0;
}

export async function cancelPendingJobs(t: Db, invitationId: string, types?: JobType[], reason = 'No longer needed') {
  const rows = await t.query<{ id: string }>(
    `update glowleaf.email_jobs set status = 'CANCELLED', error_message = $3, executed_at = $4
     where invitation_id = $1 and status = 'PENDING' ${types ? `and job_type = any($2::text[])` : `and $2::text[] is not null`}
     returning id`,
    [invitationId, types ?? [], reason, now()],
  );
  return rows.length;
}

export async function isSuppressed(t: Db, email: string) {
  const r = await t.query(`select 1 from glowleaf.suppression_list where lower(email) = lower($1)`, [email]);
  return r.length > 0;
}

/** Creator-bound sends are blocked for suppressed addresses (opt-out precedence). */
export async function guardCreatorRecipient(t: Db, email: string) {
  return !(await isSuppressed(t, email));
}
