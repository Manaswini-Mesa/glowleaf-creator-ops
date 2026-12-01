import ExcelJS from 'exceljs';
import { CREATOR_COLUMNS, INVITATION_COLUMNS } from './validate';

type C = { creator_id: string; name: string; email: string; niche: string; standard_fee: number; max_fee: number };
type I = { invite_id: string; creator_id: string; campaign: string; deliverables: string; post_deadline: string; manager_email: string };

function style(ws: ExcelJS.Worksheet) {
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 24; });
}

export async function buildWorkbook(creators: C[], invitations: I[]) {
  const wb = new ExcelJS.Workbook();
  const c = wb.addWorksheet('Creators');
  c.addRow([...CREATOR_COLUMNS]);
  for (const r of creators) c.addRow(CREATOR_COLUMNS.map((k) => r[k]));
  style(c);
  const i = wb.addWorksheet('Invitations');
  i.addRow([...INVITATION_COLUMNS]);
  for (const r of invitations) i.addRow(INVITATION_COLUMNS.map((k) => r[k]));
  style(i);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** The blank template with the single sample row from the brief. */
export const templateWorkbook = () =>
  buildWorkbook(
    [{ creator_id: 'C001', name: 'Riya Kapoor', email: 'riya.kapoor@example.com', niche: 'Skincare', standard_fee: 10000, max_fee: 14000 }],
    [{ invite_id: 'INV-001', creator_id: 'C001', campaign: 'Glow Serum Launch', deliverables: '1 Reel and 2 Stories', post_deadline: '2026-12-15', manager_email: 'manager@example.com' }],
  );

const PEOPLE: [string, string, number, number][] = [
  ['Riya Kapoor', 'Skincare', 10000, 14000], ['Aarav Mehta', 'Grooming', 8000, 11000], ['Ishita Rao', 'Beauty', 12000, 15000],
  ['Kabir Shah', 'Lifestyle', 9000, 12000], ['Meera Iyer', 'Skincare', 15000, 19000], ['Zoya Khan', 'Wellness', 7000, 9500],
  ['Dev Malhotra', 'Fitness', 11000, 13500], ['Ananya Bose', 'Beauty', 13000, 16000], ['Nikhil Verma', 'Lifestyle', 6000, 8000],
  ['Tara Nair', 'Skincare', 9500, 12500], ['Sana Qureshi', 'Makeup', 14000, 17500], ['Rohan Pillai', 'Grooming', 8500, 10500],
];

/** A 12-creator demo roster with example.com addresses (never real people). */
export function demoRoster(opts: { campaign: string; startInvite: number; creatorPrefix: string; deadline: string; managerEmail: string }) {
  const creators: C[] = PEOPLE.map(([name, niche, std, max], k) => ({
    creator_id: `${opts.creatorPrefix}${String(k + 1).padStart(3, '0')}`, name, niche, standard_fee: std, max_fee: max,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
  }));
  const invitations: I[] = creators.map((c, k) => ({
    invite_id: `INV-${String(opts.startInvite + k).padStart(3, '0')}`, creator_id: c.creator_id, campaign: opts.campaign,
    deliverables: k % 3 === 0 ? '1 Reel and 2 Stories' : k % 3 === 1 ? '2 Reels' : '1 Reel and 3 Stories', post_deadline: opts.deadline, manager_email: opts.managerEmail,
  }));
  return { creators, invitations };
}
