'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { customReplyAction, fastForwardAction, scenarioAction } from '../../actions';

const SCENARIOS: [string, string][] = [
  ['ACCEPT_STANDARD', 'Accept standard fee'], ['COUNTER_WITHIN_MAX', 'Ask within maximum'], ['ABOVE_MAX_THEN_ACCEPT', 'Above max → accept counter'],
  ['ABOVE_MAX_THEN_REJECT', 'Above max → reject counter'], ['EXCLUSIVITY', 'Ask for exclusivity'], ['AD_USAGE', 'Ask for ad usage rights'],
  ['UNCLEAR', 'Unclear reply'], ['SILENT', 'Remain silent'], ['OPT_OUT', 'No further emails'],
];

export function SimPanel({ invitationId }: { invitationId: string }) {
  const { pending, result, run } = useAction();
  const [text, setText] = useState('');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {SCENARIOS.map(([k, label]) => (
          <Button key={k} size="sm" variant="outline" disabled={pending} onClick={() => run(() => scenarioAction(invitationId, k))}>{label}</Button>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input className="field" placeholder="Or type a custom creator reply…" value={text} onChange={(e) => setText(e.target.value)} />
        <Button size="sm" className="h-10 shrink-0" disabled={pending || !text.trim()} onClick={() => run(() => customReplyAction(invitationId, text), (r) => r.ok && setText(''))}>Send as creator</Button>
      </div>
      <div className="flex items-center gap-2">{pending && <Loader2 size={14} className="animate-spin" />}<ResultLine result={result} /></div>
    </div>
  );
}

export function FastForward({ batchId }: { batchId: string }) {
  const { pending, result, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {[[61, '+61 min (reminder)'], [30, '+30 min'], [121, '+121 min (deadline)']].map(([m, label]) => (
        <Button key={m} size="sm" variant="outline" disabled={pending} onClick={() => run(() => fastForwardAction(batchId, Number(m)))}>{label}</Button>
      ))}
      {pending && <Loader2 size={14} className="animate-spin" />}
      <ResultLine result={result} />
    </div>
  );
}
