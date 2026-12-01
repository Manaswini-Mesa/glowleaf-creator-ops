import Link from 'next/link';
import { Download, FileSpreadsheet } from 'lucide-react';
import { getBatch } from '@/lib/data/queries';
import { effectiveMode } from '@/lib/settings';
import { isDemoViewer } from '@/lib/auth';
import type { Issue, ValidationReport } from '@/lib/excel/validate';
import { inr } from '@/lib/format';
import { Card, CardTitle, Notice, PageHeader, Stat, StatusBadge, buttonClass, Badge } from '@/components/ui';
import { Dropzone, StartOutreach } from './client';
import { loadSampleAction } from '../../actions';

export default async function UploadPage({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const { batch: batchId } = await searchParams;
  const batch = batchId && /^[0-9a-f-]{36}$/i.test(batchId) ? await getBatch(batchId) : null;
  const mode = (await isDemoViewer()) ? 'simulation' : await effectiveMode();

  return (
    <>
      <PageHeader title="New campaign" sub="Upload the roster workbook. Nothing is sent until every row passes and you press Start outreach." right={<>
        <a href="/api/template" className={buttonClass('outline', 'sm')}><Download size={14} /> Template</a>
        <form action={loadSampleAction}><button className={buttonClass('ghost', 'sm')}><FileSpreadsheet size={14} /> Load sample data</button></form>
      </>} />

      {!batch && <Dropzone />}

      {batch && (() => {
        const v = batch.validation as { ok: boolean; issues: Issue[]; summary: ValidationReport['summary'] };
        const parsed = batch.parsed as { creators: ValidationReport['creators']; invitations: ValidationReport['invitations'] } | null;
        const errors = v.issues.filter((i) => i.severity === 'error');
        const warnings = v.issues.filter((i) => i.severity === 'warning');
        const byId = new Map((parsed?.creators ?? []).map((c) => [c.creator_id, c]));
        const suppressed = new Set(v.summary.suppressedInvitations);
        return (
          <div className="space-y-6">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-muted">Uploaded file</div>
                  <div className="mt-0.5 text-lg font-semibold">{batch.file_name}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={batch.status} />
                  <Link href="/upload" className={buttonClass('outline', 'sm')}>Upload another file</Link>
                </div>
              </div>
            </Card>

            {!v.ok && (
              <Notice tone="bad" title={`This file can't be used yet: ${errors.length} problem${errors.length === 1 ? '' : 's'} found`}>
                No emails have been sent and nothing was saved to the creator database. Fix the rows below and upload the workbook again.
              </Notice>
            )}

            {v.issues.length > 0 && (
              <Card pad={false}>
                <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-3">
                  <CardTitle sub={`${errors.length} error(s), ${warnings.length} warning(s)`}>Validation report</CardTitle>
                  <a href={`/api/upload/${batch.id}/report`} className={buttonClass('outline', 'sm')}><Download size={14} /> Download report (CSV)</a>
                </div>
                <div className="overflow-x-auto">
                  <table className="tbl">
                    <thead><tr><th></th><th>Sheet</th><th>Row</th><th>Column</th><th>Problem</th><th>Recommended correction</th></tr></thead>
                    <tbody>{[...errors, ...warnings].map((i, n) => (
                      <tr key={n}>
                        <td><Badge tone={i.severity === 'error' ? 'bad' : 'warn'}>{i.severity}</Badge></td>
                        <td>{i.sheet}</td><td className="num">{i.row ?? '—'}</td><td className="font-mono text-xs">{i.column ?? '—'}</td>
                        <td>{i.problem}</td><td className="text-muted">{i.fix}</td>
                      </tr>))}</tbody>
                  </table>
                </div>
              </Card>
            )}

            {v.ok && parsed && (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                  <Stat label="Creators" value={v.summary.creatorCount} />
                  <Stat label="Invitations" value={v.summary.invitationCount} />
                  <Stat label="Standard fees (total)" value={inr(v.summary.totalStandardFees)} />
                  <Stat label="Approved maximum (total)" value={inr(v.summary.totalMaxFees)} />
                  <Stat label="Validation" value="Passed" accent hint={warnings.length ? `${warnings.length} warning(s)` : 'No issues'} />
                </div>
                <Card pad={false}>
                  <div className="p-6 pb-3"><CardTitle sub={`Campaign${v.summary.campaigns.length > 1 ? 's' : ''}: ${v.summary.campaigns.join(', ')} · reports to ${v.summary.managerEmails.join(', ')}`}>Review before sending</CardTitle></div>
                  <div className="overflow-x-auto">
                    <table className="tbl">
                      <thead><tr><th>Invite</th><th>Creator</th><th>Email</th><th>Campaign</th><th>Deliverables</th><th>Post by</th><th className="text-right">Offer</th><th className="text-right">Max</th></tr></thead>
                      <tbody>{parsed.invitations.map((i) => {
                        const c = byId.get(i.creator_id)!;
                        return (
                          <tr key={i.invite_id} className={suppressed.has(i.invite_id) ? 'opacity-50' : ''}>
                            <td className="font-medium">{i.invite_id}</td><td>{c.name}</td>
                            <td className="text-muted">{c.email}{suppressed.has(i.invite_id) && <Badge tone="bad" className="ml-2">opted out</Badge>}</td>
                            <td>{i.campaign}</td><td className="text-muted">{i.deliverables}</td><td className="num">{i.post_deadline}</td>
                            <td className="num text-right">{inr(c.standard_fee)}</td><td className="num text-right text-muted">{inr(c.max_fee)}</td>
                          </tr>);
                      })}</tbody>
                    </table>
                  </div>
                </Card>
                {batch.status === 'VALIDATED' ? (
                  <StartOutreach batchId={batch.id} mode={mode}
                    recipients={[...new Set(parsed.invitations.filter((i) => !suppressed.has(i.invite_id)).map((i) => byId.get(i.creator_id)!.email))].sort()} />
                ) : (
                  <Notice tone="info" title="Outreach already started">This upload is being processed. <Link className="underline" href="/invitations">Track invitations →</Link></Notice>
                )}
              </>
            )}
          </div>
        );
      })()}
    </>
  );
}
