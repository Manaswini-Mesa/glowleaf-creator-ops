import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCampaign, listInvitations } from '@/lib/data/queries';
import { inr, relative } from '@/lib/format';
import { Card, PageHeader, Stat, StatusBadge, buttonClass, SimTag } from '@/components/ui';
import { InviteTable } from '@/components/InviteTable';
import { ProductField } from './client';

export default async function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = await getCampaign(id);
  if (!c) notFound();
  const rows = await listInvitations({ campaignId: id });
  return (
    <>
      <PageHeader title={c.campaign_name} sub={<>{c.campaign_status === 'PROCESSING' ? `Processing · deadline ${relative(c.deadline_at)}` : 'Completed. Summary sent to the manager.'} {c.batch_mode === 'simulation' && <SimTag />}</>}
        right={<><StatusBadge status={c.campaign_status} /><Link href="/campaigns" className={buttonClass('outline', 'sm')}>All campaigns</Link></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Invitations" value={c.total} /><Stat label="Confirmed" value={c.confirmed} accent /><Stat label="Declined" value={c.declined} />
        <Stat label="No response" value={c.no_response} /><Stat label="Escalated" value={c.escalations} /><Stat label="Still open" value={c.open} />
        <Stat label="Agreed fees" value={inr(c.agreed_total ?? 0)} />
      </div>
      <Card className="mt-6"><ProductField id={c.id} product={c.product ?? ''} /></Card>
      <Card pad={false} className="mt-6"><InviteTable rows={rows} showCampaign={false} /></Card>
    </>
  );
}
