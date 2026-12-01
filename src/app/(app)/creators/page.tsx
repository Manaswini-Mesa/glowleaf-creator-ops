import { listCreators } from '@/lib/data/queries';
import { Card, Empty, LinkButton, PageHeader } from '@/components/ui';
import { CreatorRows } from './client';

export default async function Creators() {
  const rows = await listCreators();
  return (
    <>
      <PageHeader title="Creator Database" sub="Everyone Glowleaf works with. Opt-outs always win over new outreach, and fee edits never change invitations already sent." />
      {rows.length === 0 ? <Empty title="No creators yet" action={<LinkButton href="/upload">New campaign</LinkButton>}>Creators are added from the Creators sheet when outreach starts.</Empty> : (
        <Card pad={false}><CreatorRows rows={rows} /></Card>
      )}
    </>
  );
}
