'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { ResultLine, useAction } from '@/components/client';
import { updateCreatorAction } from '../../actions';
import { inr } from '@/lib/format';

type Row = { id: string; creator_id: string; name: string; email: string; niche: string | null; standard_fee: number; max_fee: number; opted_out: boolean; collaborations: number; confirmed: number; suppressed: boolean };

export function CreatorRows({ rows }: { rows: Row[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Niche</th><th className="text-right">Standard</th><th className="text-right">Maximum</th><th>Opt-out</th><th className="text-right">Collaborations</th><th></th></tr></thead>
        <tbody>{rows.map((c) => editing === c.id ? <EditRow key={c.id} c={c} done={() => setEditing(null)} /> : (
          <tr key={c.id}>
            <td className="font-mono text-xs">{c.creator_id}</td><td className="font-medium">{c.name}</td><td className="text-muted">{c.email}</td><td className="text-muted">{c.niche ?? '—'}</td>
            <td className="num text-right">{inr(c.standard_fee)}</td><td className="num text-right">{inr(c.max_fee)}</td>
            <td>{c.opted_out || c.suppressed ? <Badge tone="bad">Opted out</Badge> : <span className="text-faint">—</span>}</td>
            <td className="num text-right">{c.confirmed}/{c.collaborations}</td>
            <td className="text-right"><button aria-label={`Edit ${c.name}`} onClick={() => setEditing(c.id)} className="rounded-full p-2 text-muted hover:bg-card-2 hover:text-ink"><Pencil size={14} /></button></td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

function EditRow({ c, done }: { c: Row; done: () => void }) {
  const [f, setF] = useState({ name: c.name, email: c.email, niche: c.niche ?? '', standard_fee: String(c.standard_fee), max_fee: String(c.max_fee) });
  const { pending, result, run } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <tr className="bg-card-2">
      <td className="font-mono text-xs">{c.creator_id}</td>
      <td><input className="field" value={f.name} onChange={set('name')} /></td>
      <td><input className="field" value={f.email} onChange={set('email')} /></td>
      <td><input className="field" value={f.niche} onChange={set('niche')} /></td>
      <td><input className="field num w-28 text-right" value={f.standard_fee} onChange={set('standard_fee')} /></td>
      <td><input className="field num w-28 text-right" value={f.max_fee} onChange={set('max_fee')} /></td>
      <td colSpan={3}>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={pending} onClick={() => run(() => updateCreatorAction({ id: c.id, ...f }), (r) => { if (r.ok) done(); })}>Save</Button>
          <Button size="sm" variant="ghost" onClick={done}>Cancel</Button>
        </div>
        <ResultLine result={result} />
      </td>
    </tr>
  );
}
