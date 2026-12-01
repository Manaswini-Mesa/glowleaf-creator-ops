import { NextResponse } from 'next/server';
import { recordUpload } from '@/lib/workflow/outreach';
import { MAX_FILE_BYTES } from '@/lib/excel/validate';
import { rateLimit } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const rl = await rateLimit('upload', 30, 600);
  if (!rl.ok) return NextResponse.json({ error: 'Too many uploads. Wait a few minutes and try again.' }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Attach an .xlsx file.' }, { status: 400 });
  if (file.size > MAX_FILE_BYTES * 2) return NextResponse.json({ error: 'File is larger than 5 MB.' }, { status: 413 });
  const buf = Buffer.from(await file.arrayBuffer());
  const { batchId, report } = await recordUpload(buf, file.name || 'upload.xlsx');
  return NextResponse.json({ batchId, ok: report.ok });
}
