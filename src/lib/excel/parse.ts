import ExcelJS from 'exceljs';

export type CellValue = string | number | Date | boolean | null;
export interface SheetData {
  name: string;
  headers: { column: number; raw: string; key: string }[];
  rows: { rowNumber: number; values: Record<string, CellValue> }[];
}

/** Normalises any ExcelJS cell value (hyperlink, rich text, formula, date…) to a primitive. */
export function cellToPrimitive(v: ExcelJS.CellValue): CellValue {
  if (v == null) return null;
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if ('richText' in o && Array.isArray(o.richText)) return cellToPrimitive((o.richText as { text: string }[]).map((r) => r.text).join(''));
    if ('text' in o && 'hyperlink' in o) {
      const text = o.text as unknown;
      if (typeof text === 'string') return cellToPrimitive(text.replace(/^mailto:/i, ''));
      return cellToPrimitive(text as ExcelJS.CellValue);
    }
    if ('result' in o) return cellToPrimitive(o.result as ExcelJS.CellValue);
    if ('formula' in o || 'sharedFormula' in o) return null;
    if ('error' in o) return null;
  }
  return String(v);
}

export const normaliseHeader = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, '_');

export async function readWorkbook(buf: ArrayBuffer | Buffer): Promise<Map<string, SheetData>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as ArrayBuffer);
  const out = new Map<string, SheetData>();
  wb.eachSheet((ws) => {
    const headerRow = ws.getRow(1);
    const headers: SheetData['headers'] = [];
    headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
      const raw = cellToPrimitive(cell.value);
      if (raw != null) headers.push({ column: col, raw: String(raw), key: normaliseHeader(String(raw)) });
    });
    const rows: SheetData['rows'] = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const values: Record<string, CellValue> = {};
      let any = false;
      for (const h of headers) {
        const v = cellToPrimitive(row.getCell(h.column).value);
        values[h.key] = v;
        if (v != null) any = true;
      }
      if (any) rows.push({ rowNumber, values });
    });
    out.set(normaliseHeader(ws.name), { name: ws.name, headers, rows });
  });
  return out;
}
