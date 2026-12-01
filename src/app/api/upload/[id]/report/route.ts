import { getBatch } from '@/lib/data/queries';
import { issuesToCsv, type Issue } from '@/lib/excel/validate';

export const runtime = 'nodejs';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 });
  const b = await getBatch(id);
  if (!b) return new Response('Not found', { status: 404 });
  const issues = ((b.validation as { issues?: Issue[] }).issues ?? []);
  const name = b.file_name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_');
  return new Response('﻿' + issuesToCsv(issues), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}_validation_report.csv"` },
  });
}
