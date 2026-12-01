import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { dashboard } from '@/lib/data/queries';
import { inr, relative, dateTime } from '@/lib/format';
import { Card, CardTitle, Empty, LinkButton, PageHeader, SimTag, Stat, StatusBadge, Badge } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { loadSampleAction, tickAction } from '../actions';

export default async function Overview() {
  const { k, campaigns, responses, attention, activity, batches, jobStats } = await dashboard();
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

  if (k.invitations === 0 && k.campaigns === 0) {
    return (
      <>
        <PageHeader title="Overview" sub="Where every creator invitation stands, and what still needs you." right={<span className="text-sm text-muted">{today}</span>} />
        <Empty title="No campaigns yet" action={<>
          <LinkButton href="/upload">New campaign</LinkButton>
          <form action={loadSampleAction}><button className="h-11 px-4 text-sm font-medium text-ink hover:underline">Load sample data</button></form>
        </>}>
          Upload the Glowleaf roster workbook. Every row is checked before anything is sent, each creator gets one personalised email, and fees are negotiated only within the approved maximum.
        </Empty>
      </>
    );
  }

  const completion = k.invitations ? Math.round((k.finalized / k.invitations) * 100) : 0;
  return (
    <>
      <PageHeader title="Overview" sub="Where every creator invitation stands, and what still needs you." right={<>
        <span className="text-sm text-muted">{today}</span>
        <ActionButton action={tickAction} variant="outline">Run scheduler now</ActionButton>
      </>} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
        <Stat label="Confirmed collaborations" value={k.confirmed} hint={`of ${k.invitations} invitations`} accent />
        <Stat label="Agreed value" value={inr(k.agreed_total ?? 0)} hint={`Avg ${inr(k.agreed_avg)}`} />
        <Stat label="Outreach completion" value={`${completion}%`} hint={`${k.open} still open`} />
        <Stat label="Pending escalations" value={k.escalations} hint={k.escalations ? 'Needs your decision' : 'Nothing waiting'} />
        <Stat label="Campaigns" value={k.campaigns} hint={`${k.creators} creators on file`} />
        <Stat label="Invitations" value={k.invitations} />
        <Stat label="Declined" value={k.declined} />
        <Stat label="No response" value={k.no_response} />
        <Stat label="Average agreed fee" value={inr(k.agreed_avg)} />
        <Stat label="Email jobs" value={(jobStats.DONE ?? 0)} hint={`${jobStats.PENDING ?? 0} scheduled · ${jobStats.FAILED ?? 0} failed`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3" pad={false}>
          <div className="p-6 pb-2"><CardTitle action={<Link href="/campaigns" className="text-xs text-muted hover:text-ink">All campaigns</Link>}>Recent campaigns</CardTitle></div>
          <table className="tbl">
            <thead><tr><th>Campaign</th><th>Status</th><th className="text-right">Confirmed</th><th className="text-right">Agreed</th></tr></thead>
            <tbody>{campaigns.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.campaign_name}</Link> {c.batch_mode === 'simulation' && <SimTag />}
                  <div className="text-xs text-muted">{c.total} invitations · {c.open} open</div></td>
                <td><StatusBadge status={c.campaign_status} /></td>
                <td className="num text-right">{c.confirmed}/{c.total}</td>
                <td className="num text-right">{inr(c.agreed_total ?? 0)}</td>
              </tr>))}</tbody>
          </table>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle sub="Escalations and failed sends">Needs your attention</CardTitle>
          {attention.length === 0 ? <p className="text-sm text-muted">Nothing needs you right now.</p> : (
            <ul className="space-y-2">{attention.map((i) => (
              <li key={i.id}>
                <Link href={`/invitations/${i.id}`} className="flex items-center justify-between gap-3 rounded-2xl bg-card-2 px-4 py-3 transition hover:brightness-110">
                  <div className="min-w-0"><div className="text-sm font-medium">{i.invite_id} · {i.creator_name}</div><div className="truncate text-xs text-muted">{i.campaign_name}</div></div>
                  <StatusBadge status={i.current_status === 'MANAGER_REVIEW' ? 'ESCALATED' : 'FAILED'} />
                </Link>
              </li>))}</ul>
          )}
        </Card>

        <Card className="lg:col-span-3">
          <CardTitle action={<Link href="/email?view=inbound" className="text-xs text-muted hover:text-ink">All replies</Link>}>Recent creator responses</CardTitle>
          {responses.length === 0 ? <p className="text-sm text-muted">No replies yet.</p> : (
            <ul className="divide-y divide-[color:var(--border)]">{responses.map((m) => (
              <li key={m.id} className="py-3">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <Link href={`/invitations/${m.invitation_id}`} className="font-medium hover:underline">{m.invite_id} · {m.creator_name}</Link>
                  <span className="text-xs text-muted">{relative(m.created_at)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-muted">{m.body}</p>
                {m.decision && <p className="mt-1 text-xs text-faint">→ {m.decision.split(':')[0]}</p>}
              </li>))}</ul>
          )}
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardTitle sub="Each upload runs until every invitation is accounted for">Workflow status</CardTitle>
            {batches.length === 0 ? <p className="text-sm text-muted">No outreach running.</p> : (
              <ul className="space-y-3">{batches.map((b) => (
                <li key={b.id} className="rounded-2xl bg-card-2 px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{b.file_name}</span><StatusBadge status={b.status} /></div>
                  <div className="mt-1 text-xs text-muted">
                    {b.invitations - b.open}/{b.invitations} accounted for · {b.status === 'PROCESSING' ? `deadline ${relative(b.deadline_at)}` : `summary ${b.summary_sent_at ? `sent ${dateTime(b.summary_sent_at)}` : 'queued'}`}
                    {b.mode === 'simulation' && ' · simulated'}
                  </div>
                </li>))}</ul>
            )}
          </Card>
          <Card>
            <CardTitle action={<Link href="/email" className="text-xs text-muted hover:text-ink">Email activity</Link>}>Recent email activity</CardTitle>
            <ul className="space-y-2.5">{activity.map((m) => (
              <li key={m.id} className="flex items-start gap-2 text-sm">
                <Badge tone={m.direction === 'INBOUND' ? 'info' : 'idle'}>{m.direction === 'INBOUND' ? 'In' : 'Out'}</Badge>
                <div className="min-w-0 flex-1"><div className="truncate">{m.subject}</div><div className="text-xs text-muted">{m.kind.replace(/_/g, ' ').toLowerCase()} · {relative(m.created_at)}</div></div>
                {m.invitation_id && <Link href={`/invitations/${m.invitation_id}`} className="text-muted hover:text-ink"><ArrowUpRight size={15} /></Link>}
              </li>))}</ul>
          </Card>
        </div>
      </div>
    </>
  );
}
