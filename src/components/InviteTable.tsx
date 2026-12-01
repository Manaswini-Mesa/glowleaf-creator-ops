import Link from 'next/link';
import type { InviteRow } from '@/lib/data/queries';
import { inr, relative } from '@/lib/format';
import { SimTag, StatusBadge } from './ui';

export function InviteTable({ rows, showCampaign = true }: { rows: InviteRow[]; showCampaign?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr>
          <th>Invite ID</th><th>Creator</th>{showCampaign && <th>Campaign</th>}<th className="text-right">Standard</th><th className="text-right">Maximum</th>
          <th className="text-right">Proposed</th><th className="text-right">Agreed</th><th>Status</th><th>Last communication</th><th>Next action</th>
        </tr></thead>
        <tbody>{rows.map((i) => (
          <tr key={i.id}>
            <td><Link href={`/invitations/${i.id}`} className="font-medium hover:underline">{i.invite_id}</Link> {i.batch_mode === 'simulation' && <SimTag />}</td>
            <td><div>{i.creator_name}</div><div className="text-xs text-muted">{i.creator_email}</div></td>
            {showCampaign && <td className="text-muted">{i.campaign_name}</td>}
            <td className="num text-right">{inr(i.standard_fee_snapshot)}</td>
            <td className="num text-right text-muted">{inr(i.max_fee_snapshot)}</td>
            <td className="num text-right">{inr(i.proposed_fee)}</td>
            <td className="num text-right font-medium">{inr(i.agreed_fee)}</td>
            <td><StatusBadge status={i.status_label} /></td>
            <td className="whitespace-nowrap text-muted">{relative(i.last_communication_at)}</td>
            <td className="text-xs text-muted">{i.next_action ?? '—'}{i.next_action_at && <div>{relative(i.next_action_at)}</div>}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}
