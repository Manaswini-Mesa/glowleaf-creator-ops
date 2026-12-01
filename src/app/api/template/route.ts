import { templateWorkbook } from '@/lib/excel/sample';

export const runtime = 'nodejs';

export async function GET() {
  const buf = await templateWorkbook();
  return new Response(new Uint8Array(buf), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': 'attachment; filename="Glowleaf_Input_Template.xlsx"',
    },
  });
}
