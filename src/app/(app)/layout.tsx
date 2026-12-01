import { Shell } from '@/components/Shell';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { effectiveMode } from '@/lib/settings';
import { currentViewer } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  let mode: 'simulation' | 'live' = 'simulation';
  let counts = { escalations: 0, review: 0 };
  let dbError: string | null = null;
  const viewer = await currentViewer();
  try {
    const d = await db();
    mode = await effectiveMode();
    const [r] = await d.query<{ e: number; r: number }>(
      `select (select count(*)::int from glowleaf.escalations where escalation_status = 'PENDING') e,
              (select count(*)::int from glowleaf.messages where processing_status in ('UNMATCHED','LATE_REVIEW','HELD_FOR_MANAGER')) r`);
    counts = { escalations: r.e, review: r.r };
  } catch (e) {
    dbError = (e as Error).message;
  }
  return (
    <Shell viewer={viewer} mode={mode} counts={counts} liveAllowed={env.emailModeAllowsLive() && !env.simulationForced()}>
      {dbError ? (
        <div className="rounded-3xl border border-line bg-card p-8">
          <h1 className="text-2xl font-semibold">Database unavailable</h1>
          <p className="mt-2 text-sm text-muted">{dbError}</p>
          <p className="mt-4 text-sm text-muted">Set <code className="font-mono">DATABASE_URL</code> to your Supabase Postgres connection string (Supabase → Project Settings → Database → Connection string, transaction pooler).</p>
        </div>
      ) : children}
    </Shell>
  );
}
