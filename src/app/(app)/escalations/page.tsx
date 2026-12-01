import Link from 'next/link';
import { listEscalations } from '@/lib/data/queries';
import { dateTime, inr } from '@/lib/format';
import { Card, Empty, Notice, PageHeader, StatusBadge, Badge } from '@/components/ui';
import { EscalationForm } from './client';

export default async function Escalations({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const rows = await listEscalations();
  const pending = rows.filter((r) => r.escalation_status === 'PENDING');
  const done = rows.filter((r) => r.escalation_status !== 'PENDING');
  return (
    <>
      <PageHeader title="Escalations" sub="Requests the rules don't cover. The system neither agrees nor refuses; you decide." />
      {rows.length === 0 && <Empty title="No escalations">Exclusivity, ad usage rights, other conditions and unusual lower fees will appear here for your decision.</Empty>}
      <div className="space-y-5">
        {pending.map((e) => (
          <Card key={e.id} className={id === e.id ? 'ring-2 ring-[color:var(--accent-strong)]' : ''}>
            <div className="grid gap-6 lg:grid-cols-5">
              <div className="lg:col-span-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/invitations/${e.invitation_id}`} className="text-lg font-semibold hover:underline">{e.invite_id}</Link>
                  <Badge tone="warn">{e.escalation_type.replace(/_/g, ' ').toLowerCase()}</Badge>
                  <span className="text-xs text-muted">{dateTime(e.created_at)}</span>
                </div>
                <div className="mt-1 text-sm text-muted">{e.creator_name} · {e.creator_email} · {e.campaign_name}</div>
                <dl className="num mt-4 grid grid-cols-3 gap-2 text-sm">
                  <div className="rounded-2xl bg-card-2 p-3"><dt className="text-xs text-muted">Standard</dt><dd className="mt-1 font-medium">{inr(e.standard_fee_snapshot)}</dd></div>
                  <div className="rounded-2xl bg-card-2 p-3"><dt className="text-xs text-muted">Approved max</dt><dd className="mt-1 font-medium">{inr(e.max_fee_snapshot)}</dd></div>
                  <div className="rounded-2xl bg-card-2 p-3"><dt className="text-xs text-muted">Creator asked</dt><dd className="mt-1 font-medium">{inr(e.proposed_fee)}</dd></div>
                </dl>
                <p className="mt-4 text-sm"><span className="text-muted">Why: </span>{e.reason}</p>
                {e.requested_conditions.length > 0 && <p className="mt-1 text-sm"><span className="text-muted">Conditions: </span>{e.requested_conditions.join('; ')}</p>}
                <blockquote className="mail mt-4 whitespace-pre-wrap rounded-2xl border-l-4 border-[color:var(--accent-strong)] bg-card-2 p-4 text-sm">{e.creator_message}</blockquote>
              </div>
              <div className="lg:col-span-2">
                {e.batch_status !== 'PROCESSING' && <div className="mb-3"><Notice tone="idle">The campaign deadline passed and the summary went out with this as ESCALATED. A decision is recorded but no email is sent.</Notice></div>}
                <EscalationForm esc={{ id: e.id, type: e.escalation_type, proposed: e.proposed_fee, offer: e.offer_fee, max: e.max_fee_snapshot, standard: e.standard_fee_snapshot }} />
              </div>
            </div>
          </Card>
        ))}
        {done.length > 0 && (
          <Card pad={false}>
            <div className="p-6 pb-2 text-[15px] font-semibold">Decided</div>
            <table className="tbl">
              <thead><tr><th>Invite</th><th>Type</th><th>Decision</th><th className="text-right">Fee</th><th>Notes</th><th>Status</th></tr></thead>
              <tbody>{done.map((e) => (
                <tr key={e.id}>
                  <td><Link className="font-medium hover:underline" href={`/invitations/${e.invitation_id}`}>{e.invite_id}</Link></td>
                  <td className="text-muted">{e.escalation_type.replace(/_/g, ' ').toLowerCase()}</td>
                  <td>{e.manager_decision?.replace(/_/g, ' ').toLowerCase() ?? '—'}</td>
                  <td className="num text-right">{inr(e.manager_fee)}</td>
                  <td className="max-w-xs truncate text-muted">{e.manager_notes ?? '—'}</td>
                  <td><StatusBadge status={e.final_status ?? e.escalation_status} /></td>
                </tr>))}</tbody>
            </table>
          </Card>
        )}
      </div>
    </>
  );
}
