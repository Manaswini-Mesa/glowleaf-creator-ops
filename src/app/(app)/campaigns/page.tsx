import Link from 'next/link';
import { listCampaigns } from '@/lib/data/queries';
import { inr, dateTime } from '@/lib/format';
import { Card, Empty, LinkButton, PageHeader, SimTag, StatusBadge } from '@/components/ui';

export default async function Campaigns() {
  const rows = await listCampaigns();
  return (
    <>
      <PageHeader title="Campaigns" sub="One row per campaign. A completed campaign can't be processed again." right={<LinkButton href="/upload" size="sm">New campaign</LinkButton>} />
      {rows.length === 0 ? <Empty title="No campaigns yet" action={<LinkButton href="/upload">New campaign</LinkButton>}>Campaigns are created from the Invitations sheet when outreach starts.</Empty> : (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Campaign</th><th>Product</th><th className="text-right">Invitations</th><th className="text-right">Confirmed</th><th className="text-right">Declined</th>
                <th className="text-right">No response</th><th className="text-right">Escalated</th><th className="text-right">Agreed fees</th><th>Status</th></tr></thead>
              <tbody>{rows.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.campaign_name}</Link> {c.batch_mode === 'simulation' && <SimTag />}<div className="text-xs text-muted">Started {dateTime(c.created_at)}</div></td>
                  <td className="text-muted">{c.product ?? '—'}</td>
                  <td className="num text-right">{c.total}</td><td className="num text-right">{c.confirmed}</td><td className="num text-right">{c.declined}</td>
                  <td className="num text-right">{c.no_response}</td><td className="num text-right">{c.escalations}</td>
                  <td className="num text-right font-medium">{inr(c.agreed_total ?? 0)}</td><td><StatusBadge status={c.campaign_status} /></td>
                </tr>))}</tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
