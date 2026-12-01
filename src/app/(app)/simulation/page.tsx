import Link from 'next/link';
import { activeSimBatches, listInvitations } from '@/lib/data/queries';
import { env } from '@/lib/env';
import { relative } from '@/lib/format';
import { Card, CardTitle, Empty, LinkButton, Notice, PageHeader, StatusBadge } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { FastForward, SimPanel } from './client';
import { tickAction, unmatchedAction } from '../../actions';

export default async function Simulation({ searchParams }: { searchParams: Promise<{ inv?: string }> }) {
  const { inv } = await searchParams;
  const batches = await activeSimBatches();
  const invites = (await listInvitations({ limit: 300 })).filter((i) => i.batch_mode === 'simulation');
  const open = invites.filter((i) => !i.final_status && i.current_status !== 'MANAGER_REVIEW' && i.gmail_thread_id);
  const selected = open.find((i) => i.id === inv) ?? open[0];
  return (
    <>
      <PageHeader title="Simulation" sub="Test every workflow without contacting anyone. Replies go through the same interpreter, rules and scheduler as live mode."
        right={<><ActionButton action={tickAction}>Run scheduler</ActionButton><ActionButton action={unmatchedAction}>Simulate unknown sender</ActionButton></>} />
      {!env.geminiKey() && <div className="mb-6"><Notice tone="warn" title="Gemini not configured">Simulated replies are read by a simple keyword interpreter, labelled “heuristic”. Add GEMINI_API_KEY to use Gemini.</Notice></div>}
      {batches.length === 0 ? (
        <Empty title="No simulated campaign running" action={<LinkButton href="/upload">New campaign</LinkButton>}>Start a campaign in simulation mode (or load the sample data) to try the scenarios.</Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardTitle sub="Pick an invitation that is waiting for the creator">Creator reply</CardTitle>
              {open.length === 0 ? <p className="text-sm text-muted">No invitations are waiting for a creator reply.</p> : (
                <>
                  <div className="mb-4 flex flex-wrap gap-1.5">{open.map((i) => (
                    <Link key={i.id} href={`/simulation?inv=${i.id}`} className={`rounded-full px-3 py-1.5 text-[13px] ${i.id === selected?.id ? 'bg-accent text-accent-ink' : 'border border-line text-muted hover:text-ink'}`}>
                      {i.invite_id} · {i.creator_name.split(' ')[0]}
                    </Link>))}</div>
                  {selected && <>
                    <p className="mb-4 text-sm text-muted">{selected.invite_id}: {selected.creator_name}, offer ₹{selected.offer_fee.toLocaleString('en-IN')} (max ₹{selected.max_fee_snapshot.toLocaleString('en-IN')}), <StatusBadge status={selected.status_label} /></p>
                    <SimPanel invitationId={selected.id} />
                  </>}
                </>
              )}
            </Card>
          </div>
          <Card>
            <CardTitle sub="Shifts the campaign clock so reminders and the deadline fire now">Time travel</CardTitle>
            <ul className="space-y-4">{batches.map((b) => (
              <li key={b.id} className="rounded-2xl bg-card-2 p-4">
                <div className="flex items-center justify-between gap-2 text-sm"><span className="truncate font-medium">{b.file_name}</span><StatusBadge status={b.status} /></div>
                <div className="mt-1 text-xs text-muted">{b.invitations - b.open}/{b.invitations} final · deadline {relative(b.deadline_at)}</div>
                {b.status === 'PROCESSING' && <div className="mt-3"><FastForward batchId={b.id} /></div>}
              </li>))}</ul>
          </Card>
        </div>
      )}
    </>
  );
}
