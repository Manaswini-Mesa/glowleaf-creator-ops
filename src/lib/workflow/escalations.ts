import { db } from '../db';
import { now } from '../clock';
import { getSettings } from '../settings';
import { managerDeclineEmail, managerTermsEmail } from '../email/templates';
import type { Escalation, ManagerDecision } from '../types';
import { cancelPendingJobs, enqueueJob, isSuppressed, lockInvitation, logEvent, updateInvitation } from './core';
import { checkBatchCompletion, loadInvite, templateOf } from './jobs';

export class EscalationError extends Error {}

const CONDITION_TYPES = ['EXCLUSIVITY', 'AD_USAGE', 'OTHER_CONDITIONS'];

/**
 * Records a manager decision. The fee for any terms the brand puts forward is
 * validated server-side against the invitation's frozen maximum; an escalation is
 * never turned into a confirmation here — the creator still has to say yes.
 */
export async function resolveEscalation(input: { escalationId: string; decision: ManagerDecision; fee?: number | null; notes?: string | null }) {
  const d = await db();
  const s = await getSettings();
  return d.tx(async (t) => {
    const [esc] = await t.query<Escalation>(`select * from glowleaf.escalations where id = $1 for update`, [input.escalationId]);
    if (!esc) throw new EscalationError('Escalation not found.');
    if (esc.escalation_status !== 'PENDING') throw new EscalationError('This escalation has already been decided.');
    const inv = (await lockInvitation(t, esc.invitation_id))!;
    const r = (await loadInvite(t, inv.id))!;
    const notes = input.notes?.trim().slice(0, 2000) || null;
    const sim = r.b_mode === 'simulation';

    let fee: number | null = null;
    if (input.decision !== 'DECLINE') {
      fee = Number(input.fee);
      if (!Number.isFinite(fee) || fee <= 0) throw new EscalationError('Enter the fee to offer the creator.');
      if (fee > inv.max_fee_snapshot) throw new EscalationError(`The fee cannot exceed the approved maximum of ${inv.max_fee_snapshot}.`);
    }
    if (input.decision === 'APPROVE_CONDITION' || input.decision === 'REJECT_CONDITION') {
      if (!CONDITION_TYPES.includes(esc.escalation_type) && esc.escalation_type !== 'LOWER_FEE') {
        throw new EscalationError('There is no condition to approve or reject on this escalation. Propose revised terms or decline.');
      }
    }

    const closed = r.b_status !== 'PROCESSING';
    await t.query(
      `update glowleaf.escalations set escalation_status = 'RESOLVED', manager_decision = $2, manager_fee = $3, manager_notes = $4, resolved_at = $5 where id = $1`,
      [esc.id, input.decision, fee, closed ? `${notes ?? ''} [Recorded after the campaign closed; no email sent.]`.trim() : notes, now()],
    );
    await logEvent(t, { invitationId: inv.id, batchId: inv.batch_id, type: 'MANAGER_DECISION', details: { decision: input.decision, fee, notes, after_close: closed }, simulated: sim });
    if (closed) return { emailed: false };

    const suppressed = await isSuppressed(t, r.c_email);
    if (input.decision === 'DECLINE') {
      await cancelPendingJobs(t, inv.id, undefined, 'Manager declined');
      await updateInvitation(t, inv, { current_status: 'FINALIZED', final_status: 'DECLINED', next_action: null, next_action_at: null }, 'DECLINED', { by: 'manager' }, sim);
      if (!suppressed) await enqueueJob(t, { type: 'REPLY', key: `${inv.invite_id}:manager:${esc.id}`, invitationId: inv.id, batchId: inv.batch_id, payload: { to: r.c_email, ...managerDeclineEmail(templateOf(r), s.email_signature), kind: 'MANAGER_DECLINE' } });
    } else {
      const approved = input.decision === 'APPROVE_CONDITION' && CONDITION_TYPES.includes(esc.escalation_type)
        ? [...new Set([...inv.approved_conditions, esc.escalation_type])] : inv.approved_conditions;
      await updateInvitation(t, inv, {
        offer_fee: fee!, offer_kind: 'MANAGER_TERMS', approved_conditions: approved, current_status: 'NEGOTIATING',
        next_action: 'Awaiting creator confirmation of manager terms', next_action_at: r.b_deadline,
      }, 'MANAGER_TERMS_SENT', { decision: input.decision, fee }, sim);
      await t.query(
        `insert into glowleaf.negotiation_logs (invitation_id, original_fee, requested_fee, counteroffer_fee, decision, explanation, created_at) values ($1,$2,$3,$4,$5,$6,$7)`,
        [inv.id, inv.standard_fee_snapshot, esc.proposed_fee, fee, `MANAGER_${input.decision}`, notes ?? 'Manager decision on escalation', now()],
      );
      if (!suppressed) {
        const mail = managerTermsEmail(templateOf(r), input.decision as 'APPROVE_CONDITION' | 'REJECT_CONDITION' | 'REVISED_TERMS', fee!, esc.requested_conditions, notes, s.email_signature);
        await enqueueJob(t, { type: 'REPLY', key: `${inv.invite_id}:manager:${esc.id}`, invitationId: inv.id, batchId: inv.batch_id, payload: { to: r.c_email, ...mail, kind: 'MANAGER_TERMS' } });
      }
    }
    await checkBatchCompletion(t, inv.batch_id);
    return { emailed: !suppressed };
  });
}
