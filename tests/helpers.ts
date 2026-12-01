import ExcelJS from 'exceljs';
import { migrate, pgliteDb, setDbForTests, type Db } from '../src/lib/db';
import { setClockForTests } from '../src/lib/clock';
import { setTransportForTests } from '../src/lib/email/transport';
import { setInterpreterForTests } from '../src/lib/ai/interpret';

export type Row = Record<string, string | number | null>;
export const CREATOR_HEADERS = ['creator_id', 'name', 'email', 'niche', 'standard_fee', 'max_fee'];
export const INVITE_HEADERS = ['invite_id', 'creator_id', 'campaign', 'deliverables', 'post_deadline', 'manager_email'];

export const creator = (n: number, over: Row = {}): Row => ({
  creator_id: `C${String(n).padStart(3, '0')}`, name: `Creator ${n}`, email: `creator${n}@example.com`, niche: 'Skincare', standard_fee: 10000, max_fee: 14000, ...over,
});
export const invite = (n: number, over: Row = {}): Row => ({
  invite_id: `INV-${String(n).padStart(3, '0')}`, creator_id: `C${String(n).padStart(3, '0')}`, campaign: 'Glow Serum Launch',
  deliverables: '1 Reel and 2 Stories', post_deadline: '2026-12-15', manager_email: 'manager@example.com', ...over,
});

export async function workbook(opts: { creators?: Row[]; invitations?: Row[]; omit?: ('Creators' | 'Invitations')[]; creatorHeaders?: string[]; inviteHeaders?: string[] }) {
  const wb = new ExcelJS.Workbook();
  if (!opts.omit?.includes('Creators')) {
    const ws = wb.addWorksheet('Creators');
    const h = opts.creatorHeaders ?? CREATOR_HEADERS;
    ws.addRow(h);
    for (const r of opts.creators ?? []) ws.addRow(h.map((k) => r[k] ?? null));
  }
  if (!opts.omit?.includes('Invitations')) {
    const ws = wb.addWorksheet('Invitations');
    const h = opts.inviteHeaders ?? INVITE_HEADERS;
    ws.addRow(h);
    for (const r of opts.invitations ?? []) ws.addRow(h.map((k) => r[k] ?? null));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const START = new Date('2026-12-01T09:00:00Z');

export async function freshDb(): Promise<Db> {
  delete process.env.GEMINI_API_KEY;
  delete process.env.DATABASE_URL;
  process.env.EMAIL_MODE = 'simulation';
  const d = await pgliteDb();
  await migrate(d);
  setDbForTests(d);
  setClockForTests(START);
  setTransportForTests(null);
  setInterpreterForTests(null);
  return d;
}

export async function count(d: Db, sql: string, params: unknown[] = []) {
  const [r] = await d.query<{ n: number }>(`select count(*)::int n from (${sql}) x`, params);
  return r.n;
}
