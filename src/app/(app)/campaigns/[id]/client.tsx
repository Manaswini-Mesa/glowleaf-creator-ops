'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { updateCampaignProductAction } from '../../../actions';

export function ProductField({ id, product }: { id: string; product: string }) {
  const [v, setV] = useState(product);
  const { pending, result, run } = useAction();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-64 flex-1"><span className="label">Product</span>
        <input className="field" value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. Glow Serum 30 ml" /></label>
      <Button size="sm" className="h-10" disabled={pending} onClick={() => run(() => updateCampaignProductAction(id, v))}>Save</Button>
      <ResultLine result={result} />
    </div>
  );
}
