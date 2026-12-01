'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { Button, Field } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { saveSettingsAction, setModeAction } from '../../actions';
import type { Settings } from '@/lib/settings';

export function ModeSwitch({ mode, liveGate, gmailConnected, gemini, database }: { mode: 'simulation' | 'live'; liveGate: boolean; gmailConnected: boolean; gemini: boolean; database: boolean }) {
  const { pending, result, run } = useAction();
  const [typed, setTyped] = useState('');
  const gates: [string, boolean][] = [['EMAIL_MODE=live on the server', liveGate], ['Supabase database', database], ['Gemini API key', gemini], ['Gmail mailbox connected', gmailConnected]];
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <span className={`rounded-full px-4 py-2 text-sm font-medium ${mode === 'simulation' ? 'bg-accent text-accent-ink' : 'border border-line text-muted'}`}>Simulation</span>
        <span className={`rounded-full px-4 py-2 text-sm font-medium ${mode === 'live' ? 'bg-[color:var(--bad)] text-white' : 'border border-line text-muted'}`}>Live</span>
      </div>
      <ul className="space-y-1.5 text-sm">{gates.map(([label, ok]) => (
        <li key={label} className="flex items-center gap-2">{ok ? <Check size={15} className="text-[color:var(--ok)]" /> : <X size={15} className="text-[color:var(--bad)]" />}<span className={ok ? '' : 'text-muted'}>{label}</span></li>))}</ul>
      {mode === 'simulation' ? (
        <div className="flex flex-wrap items-center gap-2">
          <input className="field max-w-52" placeholder="Type ENABLE LIVE" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!gates.every(([, ok]) => ok)} />
          <Button size="sm" variant="danger" disabled={pending || !gates.every(([, ok]) => ok)} onClick={() => run(() => setModeAction('live', typed))}>Enable live mode</Button>
        </div>
      ) : <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setModeAction('simulation', ''))}>Switch back to simulation</Button>}
      <ResultLine result={result} />
    </div>
  );
}

export function SettingsForm({ s }: { s: Settings }) {
  const [f, setF] = useState({
    reminder_minutes: String(s.reminder_minutes), deadline_minutes: String(s.deadline_minutes), max_clarifications: String(s.max_clarifications),
    max_reminders: String(s.max_reminders), max_negotiation_rounds: String(s.max_negotiation_rounds), email_signature: s.email_signature,
    manager_email: s.manager_email, notify_escalations: s.notify_escalations, notify_summary: s.notify_summary,
  });
  const { pending, result, run } = useAction();
  const t = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Field label="Reminder after (minutes)"><input className="field num" value={f.reminder_minutes} onChange={t('reminder_minutes')} /></Field>
      <Field label="Final deadline after upload (minutes)"><input className="field num" value={f.deadline_minutes} onChange={t('deadline_minutes')} /></Field>
      <Field label="Negotiation rounds before escalating"><input className="field num" value={f.max_negotiation_rounds} onChange={t('max_negotiation_rounds')} /></Field>
      <Field label="Maximum reminders" hint="The brief allows one."><select className="field" value={f.max_reminders} onChange={t('max_reminders')}><option value="1">1</option><option value="0">0</option></select></Field>
      <Field label="Maximum clarification requests" hint="The brief allows one."><select className="field" value={f.max_clarifications} onChange={t('max_clarifications')}><option value="1">1</option><option value="0">0</option></select></Field>
      <Field label="Also send summaries to" hint="Optional; row managers always get it."><input className="field" value={f.manager_email} onChange={t('manager_email')} placeholder="owner@glowleaf.in" /></Field>
      <div className="md:col-span-2"><Field label="Email signature"><textarea className="field min-h-20" value={f.email_signature} onChange={t('email_signature')} /></Field></div>
      <div className="space-y-2 pt-6 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.notify_escalations} onChange={(e) => setF({ ...f, notify_escalations: e.target.checked })} /> Email escalations to the manager</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.notify_summary} onChange={(e) => setF({ ...f, notify_summary: e.target.checked })} /> Email the outreach summary</label>
      </div>
      <div className="flex items-center gap-3 md:col-span-3"><Button disabled={pending} onClick={() => run(() => saveSettingsAction(f))}>Save settings</Button><ResultLine result={result} /></div>
    </div>
  );
}
