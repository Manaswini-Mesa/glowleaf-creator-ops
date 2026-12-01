import Link from 'next/link';
import { failedJobs, listMessages, messageCounts, reports } from '@/lib/data/queries';
import { dateTime } from '@/lib/format';
import { Badge, Card, CardTitle, Empty, PageHeader, SimTag, Tabs } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { resolveMessageAction, retryJobAction } from '../../actions';

const VIEWS = [['all', 'All'], ['outbox', 'Sent / outbox'], ['inbound', 'Received'], ['review', 'Review queue'], ['reports', 'Summary reports']] as const;
const REVIEW = ['UNMATCHED', 'LATE_REVIEW', 'HELD_FOR_MANAGER'];

export default async function EmailActivity({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view = 'all' } = await searchParams;
  const v = VIEWS.some(([k]) => k === view) ? view : 'all';
  const [counts, msgs, reps, failed] = await Promise.all([
    messageCounts(), v === 'reports' ? Promise.resolve([]) : listMessages(v), v === 'reports' ? reports() : Promise.resolve([]), failedJobs(),
  ]);
  const countOf: Record<string, number> = { all: counts.all, outbox: counts.outbox, inbound: counts.inbound, review: counts.review };
  return (
    <>
      <PageHeader title="Email Activity" sub="Every email sent and received, simulated ones clearly marked. Unmatched and late replies wait here for review." />
      <Tabs active={v} items={VIEWS.map(([k, label]) => ({ key: k, label, href: `/email?view=${k}`, count: countOf[k] }))} />
      {failed.length > 0 && (
        <Card className="mb-6">
          <CardTitle sub="Never marked as sent. Retry once the cause is fixed.">Failed sends</CardTitle>
          <ul className="space-y-2 text-sm">{failed.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card-2 px-4 py-3">
              <span><b>{j.invite_id ?? 'Batch'}</b> · {j.job_type.toLowerCase()} · <span className="text-[color:var(--bad)]">{j.error_message}</span></span>
              <ActionButton action={retryJobAction.bind(null, j.id)}>Retry</ActionButton>
            </li>))}</ul>
        </Card>
      )}
      {v === 'reports' ? (reps.length === 0 ? <Empty title="No summaries yet">A summary is emailed once every invitation in an upload is accounted for, or at the deadline.</Empty> : (
        <div className="space-y-4">{reps.map((r) => (
          <Card key={r.id}>
            <CardTitle sub={`${r.file_name} · to ${r.recipients.join(', ')} · ${r.sent_at ? `sent ${dateTime(r.sent_at)}` : 'not sent'}`} action={r.mode === 'simulation' ? <SimTag /> : undefined}>{r.subject}</CardTitle>
            <pre className="rounded-2xl bg-card-2 p-4 font-mono text-[13px] leading-6">{r.body}</pre>
          </Card>))}</div>
      )) : msgs.length === 0 ? <Empty title="Nothing here yet" /> : (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>When</th><th></th><th>Subject</th><th>From / to</th><th>Invite</th><th>Status</th><th></th></tr></thead>
              <tbody>{msgs.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap text-muted">{dateTime(m.created_at)}</td>
                  <td className="whitespace-nowrap"><Badge tone={m.direction === 'INBOUND' ? 'info' : 'idle'}>{m.direction === 'INBOUND' ? 'In' : m.kind.replace(/_/g, ' ').toLowerCase()}</Badge> {m.simulated && <SimTag />}</td>
                  <td className="max-w-md"><details><summary className="cursor-pointer truncate">{m.subject}</summary><pre className="mail mt-2 text-muted">{m.body}</pre>{m.decision && <p className="mt-2 text-xs text-faint">{m.decision}</p>}</details></td>
                  <td className="text-muted">{m.direction === 'INBOUND' ? m.sender : m.recipient}</td>
                  <td>{m.invitation_id ? <Link href={`/invitations/${m.invitation_id}`} className="hover:underline">{m.invite_id}</Link> : '—'}</td>
                  <td><Badge tone={REVIEW.includes(m.processing_status) ? 'warn' : m.processing_status === 'FAILED' ? 'bad' : 'idle'}>{m.processing_status.toLowerCase().replace(/_/g, ' ')}</Badge></td>
                  <td>{REVIEW.includes(m.processing_status) && <ActionButton action={resolveMessageAction.bind(null, m.id)}>Mark reviewed</ActionButton>}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
