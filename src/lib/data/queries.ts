import { db } from '../db';
import type { Batch, Escalation, Invitation, MessageRow } from '../types';

export type InviteRow = Invitation & {
  creator_name: string; creator_email: string; creator_code: string; campaign_name: string; batch_mode: string;
  has_pending_escalation: boolean; status_label: string;
};

const INVITE_SELECT = `
  select i.*, c.name creator_name, c.email creator_email, c.creator_id creator_code, cp.campaign_name, b.mode batch_mode,
    exists(select 1 from glowleaf.escalations e where e.invitation_id = i.id and e.escalation_status = 'PENDING') has_pending_escalation,
    coalesce(i.final_status, case when i.current_status = 'MANAGER_REVIEW' then 'ESCALATED' else i.current_status end) status_label
  from glowleaf.invitations i
  join glowleaf.creators c on c.id = i.creator_id
  join glowleaf.campaigns cp on cp.id = i.campaign_id
  join glowleaf.batches b on b.id = i.batch_id`;

export const FILTERS: Record<string, { label: string; where: string }> = {
  all: { label: 'All', where: 'true' },
  awaiting: { label: 'Awaiting reply', where: `i.final_status is null and i.current_status in ('VALIDATED','OUTREACH_SENT','AWAITING_REPLY','REMINDER_SENT','CLARIFICATION_SENT')` },
  negotiating: { label: 'Negotiating', where: `i.final_status is null and i.current_status = 'NEGOTIATING'` },
  confirmed: { label: 'Confirmed', where: `i.final_status = 'CONFIRMED'` },
  declined: { label: 'Declined', where: `i.final_status = 'DECLINED'` },
  no_response: { label: 'No response', where: `i.final_status = 'NO_RESPONSE'` },
  escalated: { label: 'Escalated', where: `(i.final_status = 'ESCALATED' or i.current_status = 'MANAGER_REVIEW')` },
};

export async function listInvitations(opts: { filter?: string; campaignId?: string; batchId?: string; limit?: number } = {}) {
  const d = await db();
  const f = FILTERS[opts.filter ?? 'all'] ?? FILTERS.all;
  const params: unknown[] = [];
  let where = f.where;
  if (opts.campaignId) { params.push(opts.campaignId); where += ` and i.campaign_id = $${params.length}`; }
  if (opts.batchId) { params.push(opts.batchId); where += ` and i.batch_id = $${params.length}`; }
  return d.query<InviteRow>(`${INVITE_SELECT} where ${where} order by i.created_at desc, i.invite_id limit ${opts.limit ?? 500}`, params);
}

export async function filterCounts() {
  const d = await db();
  const out: Record<string, number> = {};
  for (const [k, f] of Object.entries(FILTERS)) {
    const [r] = await d.query<{ n: number }>(`select count(*)::int n from glowleaf.invitations i where ${f.where}`);
    out[k] = r.n;
  }
  return out;
}

export async function getInvitation(id: string) {
  const d = await db();
  const [inv] = await d.query<InviteRow & { niche: string | null; product: string | null; campaign_status: string; deadline_at: Date | null }>(
    `select x.*, c.niche, cp.product, cp.campaign_status, b.deadline_at from (${INVITE_SELECT} where i.id::text = $1 or i.invite_id = upper($1)) x
     join glowleaf.creators c on c.id = x.creator_id join glowleaf.campaigns cp on cp.id = x.campaign_id join glowleaf.batches b on b.id = x.batch_id`,
    [id]);
  if (!inv) return null;
  const [messages, negotiation, events, escalations, jobs] = await Promise.all([
    d.query<MessageRow>(`select * from glowleaf.messages where invitation_id = $1 order by coalesce(sent_at, received_at, created_at), created_at`, [inv.id]),
    d.query<{ id: string; original_fee: number; requested_fee: number | null; counteroffer_fee: number | null; agreed_fee: number | null; decision: string; explanation: string; created_at: Date }>(
      `select * from glowleaf.negotiation_logs where invitation_id = $1 order by created_at`, [inv.id]),
    d.query<{ id: string; event_type: string; previous_status: string | null; new_status: string | null; details: Record<string, unknown>; simulated: boolean; created_at: Date }>(
      `select * from glowleaf.workflow_events where invitation_id = $1 order by created_at`, [inv.id]),
    d.query<Escalation>(`select * from glowleaf.escalations where invitation_id = $1 order by created_at`, [inv.id]),
    d.query<{ id: string; job_type: string; status: string; scheduled_at: Date; retry_count: number; error_message: string | null }>(
      `select id, job_type, status, scheduled_at, retry_count, error_message from glowleaf.email_jobs where invitation_id = $1 order by created_at`, [inv.id]),
  ]);
  return { inv, messages, negotiation, events, escalations, jobs };
}

export async function dashboard() {
  const d = await db();
  const [k] = await d.query<{
    campaigns: number; creators: number; invitations: number; confirmed: number; declined: number; no_response: number; escalations: number;
    agreed_total: number | null; agreed_avg: number | null; finalized: number; open: number;
  }>(`select
      (select count(*)::int from glowleaf.campaigns) campaigns,
      (select count(*)::int from glowleaf.creators) creators,
      (select count(*)::int from glowleaf.invitations) invitations,
      (select count(*)::int from glowleaf.invitations where final_status = 'CONFIRMED') confirmed,
      (select count(*)::int from glowleaf.invitations where final_status = 'DECLINED') declined,
      (select count(*)::int from glowleaf.invitations where final_status = 'NO_RESPONSE') no_response,
      (select count(*)::int from glowleaf.escalations where escalation_status = 'PENDING') escalations,
      (select sum(agreed_fee)::float8 from glowleaf.invitations where final_status = 'CONFIRMED') agreed_total,
      (select avg(agreed_fee)::float8 from glowleaf.invitations where final_status = 'CONFIRMED') agreed_avg,
      (select count(*)::int from glowleaf.invitations where final_status is not null) finalized,
      (select count(*)::int from glowleaf.invitations where final_status is null) open`);
  const [campaigns, responses, attention, activity, batches, jobStats] = await Promise.all([
    listCampaigns(5),
    d.query<MessageRow & { invite_id: string; creator_name: string }>(
      `select m.*, i.invite_id, c.name creator_name from glowleaf.messages m join glowleaf.invitations i on i.id = m.invitation_id join glowleaf.creators c on c.id = i.creator_id
       where m.direction = 'INBOUND' order by m.created_at desc limit 6`),
    d.query<InviteRow>(`${INVITE_SELECT} where i.current_status = 'MANAGER_REVIEW' or exists(select 1 from glowleaf.email_jobs j where j.invitation_id = i.id and j.status = 'FAILED') order by i.updated_at desc limit 6`),
    d.query<MessageRow>(`select * from glowleaf.messages order by created_at desc limit 8`),
    d.query<Batch & { invitations: number; open: number }>(
      `select b.*, (select count(*)::int from glowleaf.invitations i where i.batch_id = b.id) invitations,
         (select count(*)::int from glowleaf.invitations i where i.batch_id = b.id and i.final_status is null) open
       from glowleaf.batches b where b.status in ('PROCESSING','COMPLETED') order by b.created_at desc limit 5`),
    d.query<{ status: string; n: number }>(`select status, count(*)::int n from glowleaf.email_jobs group by status`),
  ]);
  return { k, campaigns, responses, attention, activity, batches, jobStats: Object.fromEntries(jobStats.map((r) => [r.status, r.n])) as Record<string, number> };
}

export async function listCampaigns(limit = 200) {
  const d = await db();
  return d.query<{
    id: string; campaign_name: string; product: string | null; campaign_status: string; created_at: Date; completed_at: Date | null; batch_id: string;
    batch_mode: string; deadline_at: Date | null; total: number; confirmed: number; declined: number; no_response: number; escalations: number; agreed_total: number | null; open: number;
  }>(`select cp.*, b.mode batch_mode, b.deadline_at,
        count(i.id)::int total,
        count(*) filter (where i.final_status = 'CONFIRMED')::int confirmed,
        count(*) filter (where i.final_status = 'DECLINED')::int declined,
        count(*) filter (where i.final_status = 'NO_RESPONSE')::int no_response,
        count(*) filter (where i.final_status = 'ESCALATED' or i.current_status = 'MANAGER_REVIEW')::int escalations,
        count(*) filter (where i.final_status is null)::int open,
        sum(i.agreed_fee) filter (where i.final_status = 'CONFIRMED')::float8 agreed_total
      from glowleaf.campaigns cp join glowleaf.batches b on b.id = cp.batch_id left join glowleaf.invitations i on i.campaign_id = cp.id
      group by cp.id, b.mode, b.deadline_at order by cp.created_at desc limit ${limit}`);
}

export async function getCampaign(id: string) {
  const all = await listCampaigns(1000);
  return all.find((c) => c.id === id) ?? null;
}

export async function listCreators() {
  const d = await db();
  return d.query<{
    id: string; creator_id: string; name: string; email: string; niche: string | null; standard_fee: number; max_fee: number; opted_out: boolean;
    collaborations: number; confirmed: number; suppressed: boolean;
  }>(`select c.*, (select count(*)::int from glowleaf.invitations i where i.creator_id = c.id) collaborations,
        (select count(*)::int from glowleaf.invitations i where i.creator_id = c.id and i.final_status = 'CONFIRMED') confirmed,
        exists(select 1 from glowleaf.suppression_list s where lower(s.email) = lower(c.email)) suppressed
      from glowleaf.creators c order by c.creator_id`);
}

export async function listEscalations() {
  const d = await db();
  return d.query<Escalation & { invite_id: string; creator_name: string; creator_email: string; campaign_name: string; standard_fee_snapshot: number; max_fee_snapshot: number; offer_fee: number; batch_status: string; final_status: string | null }>(
    `select e.*, i.invite_id, c.name creator_name, c.email creator_email, cp.campaign_name, i.standard_fee_snapshot, i.max_fee_snapshot, i.offer_fee, b.status batch_status, i.final_status
     from glowleaf.escalations e join glowleaf.invitations i on i.id = e.invitation_id join glowleaf.creators c on c.id = i.creator_id
     join glowleaf.campaigns cp on cp.id = i.campaign_id join glowleaf.batches b on b.id = i.batch_id
     order by (e.escalation_status = 'PENDING') desc, e.created_at desc`);
}

export async function listMessages(view: string) {
  const d = await db();
  const where =
    view === 'review' ? `m.processing_status in ('UNMATCHED','LATE_REVIEW','HELD_FOR_MANAGER')` :
    view === 'inbound' ? `m.direction = 'INBOUND'` :
    view === 'outbox' ? `m.direction = 'OUTBOUND'` : 'true';
  return d.query<MessageRow & { invite_id: string | null }>(
    `select m.*, i.invite_id from glowleaf.messages m left join glowleaf.invitations i on i.id = m.invitation_id where ${where} order by m.created_at desc limit 300`);
}

export async function messageCounts() {
  const d = await db();
  const [r] = await d.query<{ all: number; inbound: number; outbox: number; review: number; failed: number }>(
    `select count(*)::int "all", count(*) filter (where direction = 'INBOUND')::int inbound, count(*) filter (where direction = 'OUTBOUND')::int outbox,
       count(*) filter (where processing_status in ('UNMATCHED','LATE_REVIEW','HELD_FOR_MANAGER'))::int review,
       (select count(*)::int from glowleaf.email_jobs where status = 'FAILED') failed
     from glowleaf.messages`);
  return r;
}

export async function failedJobs() {
  const d = await db();
  return d.query<{ id: string; job_type: string; error_message: string | null; retry_count: number; invite_id: string | null; scheduled_at: Date }>(
    `select j.id, j.job_type, j.error_message, j.retry_count, j.scheduled_at, i.invite_id from glowleaf.email_jobs j left join glowleaf.invitations i on i.id = j.invitation_id
     where j.status = 'FAILED' order by j.scheduled_at desc limit 50`);
}

export async function getBatch(id: string) {
  const d = await db();
  const [b] = await d.query<Batch>(`select * from glowleaf.batches where id = $1`, [id]);
  return b ?? null;
}

export async function reports() {
  const d = await db();
  return d.query<{ id: string; batch_id: string; subject: string; body: string; recipients: string[]; created_at: Date; sent_at: Date | null; file_name: string; mode: string }>(
    `select r.*, b.file_name, b.mode from glowleaf.reports r join glowleaf.batches b on b.id = r.batch_id order by r.created_at desc`);
}

export async function activeSimBatches() {
  const d = await db();
  return d.query<Batch & { open: number; invitations: number }>(
    `select b.*, (select count(*)::int from glowleaf.invitations i where i.batch_id = b.id and i.final_status is null) open,
       (select count(*)::int from glowleaf.invitations i where i.batch_id = b.id) invitations
     from glowleaf.batches b where b.mode = 'simulation' and b.status in ('PROCESSING','COMPLETED') order by b.created_at desc limit 10`);
}
