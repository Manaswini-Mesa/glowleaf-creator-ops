'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button, Field } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { resolveEscalationAction } from '../../actions';
import type { ManagerDecision } from '@/lib/types';

const CONDITION = ['EXCLUSIVITY', 'AD_USAGE', 'OTHER_CONDITIONS', 'LOWER_FEE'];

export function EscalationForm({ esc }: { esc: { id: string; type: string; proposed: number | null; offer: number; max: number; standard: number } }) {
  const hasCondition = CONDITION.includes(esc.type);
  const defaultFee = esc.proposed != null && esc.proposed <= esc.max ? esc.proposed : Math.min(esc.offer, esc.max);
  const [fee, setFee] = useState(String(defaultFee));
  const [notes, setNotes] = useState('');
  const { pending, result, run } = useAction();
  const go = (d: ManagerDecision) => run(() => resolveEscalationAction(esc.id, d, d === 'DECLINE' ? null : Number(fee), notes));
  const over = Number(fee) > esc.max;
  return (
    <div className="space-y-3">
      <Field label={`Fee to offer (max ₹${esc.max.toLocaleString('en-IN')})`} hint={over ? 'Above the approved maximum; not allowed.' : 'The creator must still reply yes to this fee before it is confirmed.'}>
        <input className="field num" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, ''))} />
      </Field>
      <Field label="Note to include in the email (optional)">
        <textarea className="field min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. 30-day category exclusivity is fine." />
      </Field>
      <div className="flex flex-wrap gap-2">
        {hasCondition && <Button size="sm" disabled={pending || over} onClick={() => go('APPROVE_CONDITION')}>{esc.type === 'LOWER_FEE' ? 'Approve lower fee' : 'Approve condition'}</Button>}
        {hasCondition && <Button size="sm" variant="outline" disabled={pending || over} onClick={() => go('REJECT_CONDITION')}>{esc.type === 'LOWER_FEE' ? 'Reject, offer this fee' : 'Reject condition'}</Button>}
        <Button size="sm" variant="outline" disabled={pending || over} onClick={() => go('REVISED_TERMS')}>Propose revised terms</Button>
        <Button size="sm" variant="danger" disabled={pending} onClick={() => { if (confirm('Decline this collaboration? The creator will get a polite note.')) go('DECLINE'); }}>Decline collaboration</Button>
        {pending && <Loader2 size={16} className="animate-spin self-center" />}
      </div>
      <ResultLine result={result} />
    </div>
  );
}
