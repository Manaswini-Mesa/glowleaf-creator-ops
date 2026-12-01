'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { UploadCloud, Loader2, ShieldAlert, Send } from 'lucide-react';
import { Button, Card, cn } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { startOutreachAction } from '../../actions';

export function Dropzone() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    if (!/\.xlsx$/i.test(file.name)) { setError('Please choose an .xlsx workbook.'); }
    if (file.size > 5 * 1024 * 1024) { setError('The file is larger than 5 MB.'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Upload failed');
      router.push(`/upload?batch=${j.batchId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) upload(f); }}
      className={cn('flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-20 text-center transition',
        drag ? 'border-[color:var(--accent-strong)] bg-card-2' : 'border-line bg-card')}>
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent text-accent-ink">
        {busy ? <Loader2 className="animate-spin" /> : <UploadCloud />}
      </span>
      <div className="mt-5 text-lg font-semibold">{busy ? 'Checking every row…' : 'Drop the roster workbook here'}</div>
      <p className="mt-1.5 max-w-md text-sm text-muted">Glowleaf_Input_Template.xlsx with a Creators sheet and an Invitations sheet. Up to 5 MB.</p>
      <Button className="mt-6" variant="pill" disabled={busy} onClick={() => input.current?.click()}>Choose file</Button>
      <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
      {error && <p className="mt-4 text-sm text-[color:var(--bad)]">{error}</p>}
    </div>
  );
}

export function StartOutreach({ batchId, mode, recipients }: { batchId: string; mode: 'simulation' | 'live'; recipients: string[] }) {
  const { pending, result, run } = useAction();
  const [confirmed, setConfirmed] = useState(false);
  const [typed, setTyped] = useState('');
  const router = useRouter();
  const live = mode === 'live';
  const ready = !live || (confirmed && typed.trim() === 'SEND');
  return (
    <Card className={live ? 'border-[color:var(--bad)]' : ''}>
      {live ? (
        <div className="mb-5 flex gap-3">
          <ShieldAlert className="mt-0.5 shrink-0 text-[color:var(--bad)]" />
          <div>
            <div className="font-semibold">Live mode: real emails will be sent from the connected Gmail account</div>
            <p className="mt-1 text-sm text-muted">Check the {recipients.length} recipient address(es). Each gets one invitation, at most one reminder, and replies only within your approved fees.</p>
            <ul className="mt-3 max-h-48 overflow-auto rounded-2xl bg-card-2 p-3 font-mono text-xs leading-6">{recipients.map((r) => <li key={r}>{r}</li>)}</ul>
            <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I have checked these recipients</label>
            <input className="field mt-3 max-w-xs" placeholder="Type SEND to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
        </div>
      ) : (
        <p className="mb-5 text-sm text-muted"><span className="font-medium text-ink">Simulation mode.</span> No real emails will be sent. Invitations go to a local outbox and you can simulate creator replies from the Simulation page.</p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Button disabled={!ready || pending} onClick={() => run(() => startOutreachAction(batchId, live ? recipients : []), (r) => { if (r.ok) router.push('/invitations'); })}>
          {pending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} START OUTREACH
        </Button>
        <ResultLine result={result} />
      </div>
    </Card>
  );
}
