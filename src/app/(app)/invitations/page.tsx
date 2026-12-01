import { FILTERS, filterCounts, listInvitations } from '@/lib/data/queries';
import { Card, Empty, LinkButton, PageHeader, Tabs } from '@/components/ui';
import { InviteTable } from '@/components/InviteTable';

export default async function Invitations({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { filter = 'all' } = await searchParams;
  const f = FILTERS[filter] ? filter : 'all';
  const [rows, counts] = await Promise.all([listInvitations({ filter: f }), filterCounts()]);
  return (
    <>
      <PageHeader title="Invitations" sub="Every invitation, from first email to final status. Nothing drops off this list." />
      <Tabs active={f} items={Object.entries(FILTERS).map(([k, v]) => ({ key: k, label: v.label, href: `/invitations?filter=${k}`, count: counts[k] }))} />
      {rows.length === 0 ? (
        <Empty title="No invitations here" action={<LinkButton href="/upload">New campaign</LinkButton>}>Invitations appear once you upload a roster and start outreach.</Empty>
      ) : <Card pad={false}><InviteTable rows={rows} /></Card>}
    </>
  );
}
