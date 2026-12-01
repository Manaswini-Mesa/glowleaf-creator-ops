import { env, integrationReport } from '@/lib/env';
import { authMode, isDemoViewer } from '@/lib/auth';
import { getSettings, effectiveMode } from '@/lib/settings';
import { gmailConnection } from '@/lib/email/gmail';
import { Badge, Card, CardTitle, Notice, PageHeader, buttonClass } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { ModeSwitch, SettingsForm } from './client';
import { disconnectGmailAction, logoutAction } from '../../actions';

const GMAIL_MSG: Record<string, [string, 'ok' | 'bad' | 'warn']> = {
  connected: ['Gmail connected.', 'ok'], denied: ['Google sign-in was cancelled.', 'warn'], 'bad-state': ['The sign-in link expired. Try again.', 'bad'],
  'missing-client': ['Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.', 'bad'], demo: ['The demo account cannot connect Gmail.', 'warn'], error: ['Gmail connection failed.', 'bad'],
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string; reason?: string }> }) {
  const q = await searchParams;
  const [s, mode, gmail] = await Promise.all([getSettings(), effectiveMode(), gmailConnection()]);
  const report = integrationReport();
  const liveGate = env.emailModeAllowsLive() && !env.simulationForced();
  const msg = q.gmail ? GMAIL_MSG[q.gmail] : null;
  const demo = await isDemoViewer();
  return (
    <>
      <PageHeader title="Settings" sub="Connections, operating mode and timings. Fee limits come only from the uploaded roster and can't be changed by the AI."
        right={authMode() !== 'open' ? <form action={logoutAction}><button className={buttonClass('outline', 'sm')}>Sign out</button></form> : undefined} />
      {demo && <div className="mb-6"><Notice tone="info" title="Demo account">You can look around and run simulations. Mode, Gmail and settings changes are reserved for the Glowleaf manager.</Notice></div>}
      {msg && <div className="mb-6"><Notice tone={msg[1]}>{msg[0]}{q.reason && ` ${q.reason}`}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle sub="Simulation never sends real email. Live needs every gate below.">Operating mode</CardTitle>
          {demo ? <p className="text-sm text-muted">Current mode: <b>{mode}</b>. Demo campaigns always run in simulation.</p> : <ModeSwitch mode={mode} liveGate={liveGate} gmailConnected={gmail.connected} gemini={!!env.geminiKey()} database={!!env.databaseUrl()} />}
        </Card>
        <Card>
          <CardTitle sub="Sends invitations and reads replies (gmail.send + gmail.readonly)">Gmail account</CardTitle>
          {demo ? <p className="text-sm text-muted">{gmail.connected ? `Connected: ${gmail.email ?? 'yes'}` : 'Not connected'}</p> : gmail.connected ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><div className="font-medium">{gmail.email ?? 'Connected'}</div><div className="text-xs text-muted">via {gmail.source === 'env' ? 'GOOGLE_REFRESH_TOKEN' : 'OAuth'}</div></div>
              {gmail.source === 'oauth' && <ActionButton action={disconnectGmailAction} variant="danger" confirm="Disconnect Gmail? The app switches back to simulation.">Disconnect</ActionButton>}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted">Not connected. {env.gmailSender() ? `Sign in as ${env.gmailSender()}.` : 'Set GMAIL_SENDER_EMAIL first.'}</p>
              <a href="/api/gmail/connect" className={buttonClass('pill', 'sm')}>Connect Gmail</a>
              <p className="text-xs text-faint">Redirect URI to register in Google Cloud: <code className="font-mono">{env.googleRedirectUri()}</code></p>
            </div>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle sub="Names only; secret values are never shown">Integrations</CardTitle>
          <ul className="grid gap-3 md:grid-cols-2">{report.map((r) => (
            <li key={r.key} className="rounded-2xl bg-card-2 p-4">
              <div className="flex items-center justify-between gap-2"><span className="font-medium">{r.label}</span><Badge tone={r.ok ? 'ok' : 'warn'}>{r.ok ? 'Configured' : 'Missing'}</Badge></div>
              <p className="mt-1 text-xs text-muted">{r.note}</p>
              {r.missing.length > 0 && <p className="mt-1 font-mono text-[11px] text-[color:var(--warn)]">{r.missing.join(', ')}</p>}
            </li>))}</ul>
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle sub="Apply to campaigns started after you save">Workflow & notifications</CardTitle>
          {demo ? <p className="text-sm text-muted">Reminder after {s.reminder_minutes} min · deadline {s.deadline_minutes} min after upload · max {s.max_reminders} reminder · max {s.max_clarifications} clarification.</p> : <SettingsForm s={s} />}
        </Card>
      </div>
    </>
  );
}
