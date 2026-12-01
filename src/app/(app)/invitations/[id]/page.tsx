import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getInvitation } from '@/lib/data/queries';
import { dateTime, inr, longDate, relative } from '@/lib/format';
import { Badge, Card, CardTitle, Notice, PageHeader, SimTag, StatusBadge, buttonClass } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { SimPanel } from '../../simulation/client';
import { EscalationForm } from '../../escalations/client';
import { retryJobAction } from '../../../actions';

export default async function InvitationDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getInvitation(id);
  if (!data) notFound();
  const { inv, messages, negotiation, events, escalations, jobs } = data;
  const pending = escalations.find((e) => e.escalation_status === 'PENDING');
  const sim = inv.batch_mode === 'simulation';
  const open = !inv.final_status && inv.current_status !== 'MANAGER_REVIEW';

  return (
    <>
      <PageHeader title={inv.invite_id} sub={<>{inv.creator_name} · {inv.campaign_name} {sim && <SimTag />}</>}
        right={<><StatusBadge status={inv.status_label} /><Link href="/invitations" className={buttonClass('outline', 'sm')}>All invitations</Link></>} />

      {pending && (
        <div className="mb-6"><Notice tone="warn" title="Waiting for your decision">Automated messages to this creator are paused. Other invitations keep processing.</Notice></div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardTitle sub="Oldest first. Each creator reply shows how it was read and what the rules decided.">Email conversation</CardTitle>
            {messages.length === 0 ? <p className="text-sm text-muted">No emails yet.</p> : (
              <ol className="space-y-4">{messages.map((m) => {
                const ai = m.ai_result as (Record<string, unknown> & { warnings?: string[] }) | null;
                return (
                  <li key={m.id} className={`rounded-2xl border border-line p-4 ${m.direction === 'INBOUND' ? 'bg-card-2' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Badge tone={m.direction === 'INBOUND' ? 'info' : 'idle'}>{m.direction === 'INBOUND' ? 'From creator' : m.kind.replace(/_/g, ' ').toLowerCase()}</Badge>
                      {m.simulated && <SimTag />}
                      <span>{dateTime(m.sent_at ?? m.received_at ?? m.created_at)}</span>
                      <span className="truncate">· {m.direction === 'INBOUND' ? m.sender : `to ${m.recipient}`}</span>
                    </div>
                    <div className="mt-2 text-sm font-medium">{m.subject}</div>
                    <pre className="mail mt-2 text-muted">{m.body}</pre>
                    {m.direction === 'INBOUND' && (
                      <div className="mt-3 rounded-xl border border-line bg-card p-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-muted">Read by</span><Badge tone="idle">{m.ai_source ?? '—'}</Badge>
                          {ai && <><span className="text-muted">intent</span><Badge tone="info">{String(ai.intent)}</Badge></>}
                          {ai?.proposed_fee != null && <span>asked {inr(Number(ai.proposed_fee))}</span>}
                          {ai?.explicit_acceptance === true && <Badge tone="ok">explicit yes</Badge>}
                          {ai?.exclusivity_requested === true && <Badge tone="warn">exclusivity</Badge>}
                          {ai?.ad_usage_requested === true && <Badge tone="warn">ad usage</Badge>}
                          <Badge tone="idle">{m.processing_status.toLowerCase().replace(/_/g, ' ')}</Badge>
                        </div>
                        {m.ai_error && <p className="mt-2 text-[color:var(--bad)]">Interpretation failed: {m.ai_error}</p>}
                        {ai?.warnings && ai.warnings.length > 0 && <p className="mt-2 text-[color:var(--warn)]">{ai.warnings.join(' ')}</p>}
                        {m.decision && <p className="mt-2"><span className="text-muted">Decision:</span> {m.decision}</p>}
                      </div>
                    )}
                  </li>);
              })}</ol>
            )}
          </Card>

          {sim && open && inv.gmail_thread_id && (
            <Card><CardTitle sub="Simulated creator replies run through the same interpreter and rules as real ones.">Simulate a reply</CardTitle><SimPanel invitationId={inv.id} /></Card>
          )}

          <Card>
            <CardTitle>Workflow events</CardTitle>
            <ol className="space-y-2 text-sm">{events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line pb-2 last:border-0">
                <span className="w-28 shrink-0 text-xs text-muted">{dateTime(e.created_at)}</span>
                <span className="font-medium">{e.event_type.replace(/_/g, ' ').toLowerCase()}</span>
                {e.previous_status !== e.new_status && e.new_status && <span className="text-xs text-muted">{e.previous_status ?? '—'} → {e.new_status}</span>}
                {e.simulated && <SimTag />}
                {Object.keys(e.details ?? {}).length > 0 && <code className="w-full truncate pl-[7.75rem] text-[11px] text-faint">{JSON.stringify(e.details)}</code>}
              </li>))}</ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Fees</CardTitle>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[['Standard', inr(inv.standard_fee_snapshot)], ['Approved max', inr(inv.max_fee_snapshot)], ['Current offer', inr(inv.offer_fee)],
                ['Creator asked', inr(inv.proposed_fee)], ['Agreed', inr(inv.agreed_fee)], ['Offer type', inv.offer_kind.replace(/_/g, ' ').toLowerCase()]].map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-card-2 p-3"><dt className="text-xs text-muted">{k}</dt><dd className="num mt-1 font-medium">{v}</dd></div>))}
            </dl>
            <p className="mt-3 text-xs text-faint">Fees are snapshots from the upload. Later roster edits don&apos;t change them.</p>
          </Card>
          <Card>
            <CardTitle>Details</CardTitle>
            <dl className="space-y-2 text-sm">
              {[['Creator', `${inv.creator_name} (${inv.creator_code})`], ['Email', inv.creator_email], ['Niche', inv.niche ?? '—'], ['Campaign', inv.campaign_name],
                ['Deliverables', inv.deliverables], ['Post by', longDate(inv.post_deadline)], ['Manager', inv.manager_email], ['Status', inv.current_status],
                ['Final status', inv.final_status ?? '—'], ['Reminders', String(inv.reminder_count)], ['Clarifications', String(inv.clarification_count)],
                ['Next action', inv.next_action ? `${inv.next_action}${inv.next_action_at ? ` (${relative(inv.next_action_at)})` : ''}` : '—'],
                ['Campaign deadline', dateTime(inv.deadline_at)]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="text-right">{v}</dd></div>))}
            </dl>
          </Card>
          {escalations.map((e) => (
            <Card key={e.id}>
              <CardTitle action={<StatusBadge status={e.escalation_status} />}>Escalation: {e.escalation_type.replace(/_/g, ' ').toLowerCase()}</CardTitle>
              <p className="text-sm text-muted">{e.reason}</p>
              {e.requested_conditions.length > 0 && <p className="mt-2 text-sm">Conditions: {e.requested_conditions.join('; ')}</p>}
              {e.escalation_status === 'PENDING'
                ? <div className="mt-4"><EscalationForm esc={{ id: e.id, type: e.escalation_type, proposed: e.proposed_fee, offer: inv.offer_fee, max: inv.max_fee_snapshot, standard: inv.standard_fee_snapshot }} /></div>
                : <p className="mt-2 text-sm">Decision: <b>{e.manager_decision}</b>{e.manager_fee != null && ` at ${inr(e.manager_fee)}`}{e.manager_notes && ` · ${e.manager_notes}`}</p>}
            </Card>))}
          {negotiation.length > 0 && (
            <Card>
              <CardTitle>Negotiation history</CardTitle>
              <ol className="space-y-3 text-sm">{negotiation.map((n) => (
                <li key={n.id} className="rounded-2xl bg-card-2 p-3">
                  <div className="font-medium">{n.decision.replace(/_/g, ' ').toLowerCase()}</div>
                  <div className="num mt-1 text-xs text-muted">asked {inr(n.requested_fee)} · offered {inr(n.counteroffer_fee)} · agreed {inr(n.agreed_fee)}</div>
                  <div className="mt-1 text-xs text-muted">{n.explanation}</div>
                </li>))}</ol>
            </Card>
          )}
          <Card>
            <CardTitle>Scheduled jobs</CardTitle>
            <ul className="space-y-2 text-sm">{jobs.map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-2">
                <span>{j.job_type.toLowerCase()}<span className="block text-xs text-muted">{dateTime(j.scheduled_at)}{j.error_message && ` · ${j.error_message}`}</span></span>
                {j.status === 'FAILED' ? <ActionButton action={retryJobAction.bind(null, j.id)}>Retry</ActionButton> : <StatusBadge status={j.status} />}
              </li>))}</ul>
          </Card>
        </div>
      </div>
    </>
  );
}
