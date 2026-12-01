import { readWorkbook, type CellValue, type SheetData } from './parse';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const CREATOR_COLUMNS = ['creator_id', 'name', 'email', 'niche', 'standard_fee', 'max_fee'] as const;
export const INVITATION_COLUMNS = ['invite_id', 'creator_id', 'campaign', 'deliverables', 'post_deadline', 'manager_email'] as const;
const OPTIONAL_INVITATION_COLUMNS = ['product'];

export interface Issue {
  severity: 'error' | 'warning';
  sheet: string;
  row: number | null;
  column: string | null;
  problem: string;
  fix: string;
}
export interface ParsedCreator { creator_id: string; name: string; email: string; niche: string | null; standard_fee: number; max_fee: number }
export interface ParsedInvitation {
  invite_id: string; creator_id: string; campaign: string; product: string | null;
  deliverables: string; post_deadline: string; manager_email: string;
}
export interface ValidationReport {
  ok: boolean;
  fileName: string;
  fileSize: number;
  issues: Issue[];
  creators: ParsedCreator[];
  invitations: ParsedInvitation[];
  summary: {
    creatorCount: number;
    invitationCount: number;
    campaigns: string[];
    totalStandardFees: number;
    totalMaxFees: number;
    managerEmails: string[];
    suppressedInvitations: string[];
  };
}
export interface ValidationContext {
  today: string; // YYYY-MM-DD
  existingInviteIds: Set<string>;
  existingCampaigns: Map<string, string>; // lower(name) -> status
  suppressedEmails: Set<string>; // lower-case
  existingCreatorEmails: Map<string, string>; // lower(email) -> creator_id
}
export const emptyContext = (today: string): ValidationContext => ({
  today, existingInviteIds: new Set(), existingCampaigns: new Map(), suppressedEmails: new Set(), existingCreatorEmails: new Map(),
});

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s) && s.length <= 254;

const str = (v: CellValue) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

function toIsoDate(v: CellValue): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
    // Excel serial date
    if (v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400_000)).toISOString().slice(0, 10);
    return null;
  }
  const s = str(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function toFee(v: CellValue): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v);
  if (/^\d+(\.\d{1,2})?$/.test(s)) return Number(s);
  return null;
}

export function checkFile(fileName: string, size: number, head: Uint8Array): Issue[] {
  const issues: Issue[] = [];
  if (!/\.xlsx$/i.test(fileName)) {
    issues.push({ severity: 'error', sheet: '(file)', row: null, column: null, problem: `"${fileName}" is not an .xlsx workbook.`, fix: 'Save the file as Excel Workbook (.xlsx) and upload it again.' });
  }
  if (size === 0) issues.push({ severity: 'error', sheet: '(file)', row: null, column: null, problem: 'The file is empty.', fix: 'Upload the completed Glowleaf input template.' });
  if (size > MAX_FILE_BYTES) {
    issues.push({ severity: 'error', sheet: '(file)', row: null, column: null, problem: `The file is ${(size / 1048576).toFixed(1)} MB; the limit is 5 MB.`, fix: 'Remove images or unused sheets and upload again.' });
  }
  if (size > 0 && !(head[0] === 0x50 && head[1] === 0x4b)) {
    issues.push({ severity: 'error', sheet: '(file)', row: null, column: null, problem: 'The file content is not a valid .xlsx workbook.', fix: 'Re-export the workbook from Excel or Google Sheets as .xlsx.' });
  }
  return issues;
}

export async function validateWorkbook(buf: Buffer, fileName: string, ctx: ValidationContext): Promise<ValidationReport> {
  const issues: Issue[] = checkFile(fileName, buf.length, new Uint8Array(buf.subarray(0, 4)));
  const report: ValidationReport = {
    ok: false, fileName, fileSize: buf.length, issues, creators: [], invitations: [],
    summary: { creatorCount: 0, invitationCount: 0, campaigns: [], totalStandardFees: 0, totalMaxFees: 0, managerEmails: [], suppressedInvitations: [] },
  };
  if (issues.some((i) => i.severity === 'error')) return report;

  let sheets: Map<string, SheetData>;
  try {
    sheets = await readWorkbook(buf);
  } catch {
    issues.push({ severity: 'error', sheet: '(file)', row: null, column: null, problem: 'The workbook could not be opened. It may be corrupted or password-protected.', fix: 'Open it in Excel, remove any password, save as .xlsx and upload again.' });
    return report;
  }

  const err = (sheet: string, row: number | null, column: string | null, problem: string, fix: string) =>
    issues.push({ severity: 'error', sheet, row, column, problem, fix });
  const warn = (sheet: string, row: number | null, column: string | null, problem: string, fix: string) =>
    issues.push({ severity: 'warning', sheet, row, column, problem, fix });

  const creatorsSheet = sheets.get('creators');
  const invitationsSheet = sheets.get('invitations');
  if (!creatorsSheet) err('Creators', null, null, 'The "Creators" sheet is missing.', 'Add a sheet named "Creators" with columns: ' + CREATOR_COLUMNS.join(', ') + '.');
  if (!invitationsSheet) err('Invitations', null, null, 'The "Invitations" sheet is missing.', 'Add a sheet named "Invitations" with columns: ' + INVITATION_COLUMNS.join(', ') + '.');
  if (!creatorsSheet || !invitationsSheet) return report;

  const checkHeaders = (s: SheetData, required: readonly string[], optional: string[] = []) => {
    const keys = new Set(s.headers.map((h) => h.key));
    for (const c of required) if (!keys.has(c)) err(s.name, 1, c, `Required column "${c}" is missing from the header row.`, `Add a "${c}" column header in row 1 of the ${s.name} sheet.`);
    const seen = new Set<string>();
    for (const h of s.headers) {
      if (seen.has(h.key)) err(s.name, 1, h.raw, `Column "${h.raw}" appears more than once.`, 'Keep one column with this header and delete the duplicate.');
      seen.add(h.key);
      if (!required.includes(h.key) && !optional.includes(h.key)) warn(s.name, 1, h.raw, `Column "${h.raw}" is not used and will be ignored.`, 'No action needed, or remove the column.');
    }
    return required.every((c) => keys.has(c));
  };
  const creatorHeadersOk = checkHeaders(creatorsSheet, CREATOR_COLUMNS);
  const invitationHeadersOk = checkHeaders(invitationsSheet, INVITATION_COLUMNS, OPTIONAL_INVITATION_COLUMNS);
  if (!creatorHeadersOk || !invitationHeadersOk) return report;

  if (creatorsSheet.rows.length === 0) err(creatorsSheet.name, null, null, 'The Creators sheet has no data rows.', 'Add at least one creator below the header row.');
  if (invitationsSheet.rows.length === 0) err(invitationsSheet.name, null, null, 'The Invitations sheet has no data rows.', 'Add at least one invitation below the header row.');

  // ---- Creators ----
  const creators = new Map<string, ParsedCreator>();
  const creatorEmails = new Map<string, string>();
  const S = creatorsSheet.name;
  for (const { rowNumber: r, values: v } of creatorsSheet.rows) {
    let rowOk = true;
    const id = str(v.creator_id);
    const name = str(v.name);
    const email = str(v.email).toLowerCase();
    const niche = str(v.niche) || null;
    if (!id) { err(S, r, 'creator_id', 'Creator ID is empty.', 'Enter a unique creator ID such as C001.'); rowOk = false; }
    else if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) { err(S, r, 'creator_id', `Creator ID "${id}" contains spaces or symbols.`, 'Use letters, numbers, "-" or "_" only (e.g. C001).'); rowOk = false; }
    else if (creators.has(id)) { err(S, r, 'creator_id', `Creator ID "${id}" is listed more than once.`, 'Keep one row per creator ID, or give the other creator a new ID.'); rowOk = false; }
    if (!name) { err(S, r, 'name', 'Creator name is empty.', 'Enter the creator\'s name.'); rowOk = false; }
    if (!email) { err(S, r, 'email', 'Creator email is empty.', 'Enter the creator\'s email address.'); rowOk = false; }
    else if (!isEmail(email)) { err(S, r, 'email', `"${email}" is not a valid email address.`, 'Correct the address, e.g. name@example.com.'); rowOk = false; }
    else if (creatorEmails.has(email)) { err(S, r, 'email', `Email ${email} is also used by creator ${creatorEmails.get(email)}.`, 'Each creator needs their own email address.'); rowOk = false; }
    else if (id && ctx.existingCreatorEmails.has(email) && ctx.existingCreatorEmails.get(email) !== id) {
      err(S, r, 'email', `Email ${email} already belongs to creator ${ctx.existingCreatorEmails.get(email)} in the creator database.`, `Use creator ID ${ctx.existingCreatorEmails.get(email)} for this person, or correct the email.`); rowOk = false;
    }
    if (!niche) warn(S, r, 'niche', 'Niche is empty.', 'Optional, but helps with reporting.');
    const std = toFee(v.standard_fee);
    const max = toFee(v.max_fee);
    if (v.standard_fee == null) { err(S, r, 'standard_fee', 'Standard fee is empty.', 'Enter the standard fee as a number, e.g. 10000.'); rowOk = false; }
    else if (std == null) { err(S, r, 'standard_fee', `Standard fee "${str(v.standard_fee)}" is not a number.`, 'Enter digits only, without ₹ or commas, e.g. 10000.'); rowOk = false; }
    else if (std <= 0) { err(S, r, 'standard_fee', 'Standard fee must be greater than zero.', 'Enter the fee the brand normally pays.'); rowOk = false; }
    if (v.max_fee == null) { err(S, r, 'max_fee', 'Maximum fee is empty.', 'Enter the approved maximum fee as a number, e.g. 14000.'); rowOk = false; }
    else if (max == null) { err(S, r, 'max_fee', `Maximum fee "${str(v.max_fee)}" is not a number.`, 'Enter digits only, without ₹ or commas, e.g. 14000.'); rowOk = false; }
    else if (max <= 0) { err(S, r, 'max_fee', 'Maximum fee must be greater than zero.', 'Enter the approved maximum fee.'); rowOk = false; }
    if (std != null && max != null && std > 0 && max > 0 && max < std) {
      err(S, r, 'max_fee', `Maximum fee (${max}) is lower than the standard fee (${std}).`, 'Set max_fee equal to or higher than standard_fee.'); rowOk = false;
    }
    if (id && !creators.has(id)) {
      if (rowOk) creators.set(id, { creator_id: id, name, email, niche, standard_fee: std!, max_fee: max! });
      else creators.set(id, null as unknown as ParsedCreator); // remember the ID exists (avoid cascading "not found")
    }
    if (email && isEmail(email) && !creatorEmails.has(email)) creatorEmails.set(email, id);
  }

  // ---- Invitations ----
  const I = invitationsSheet.name;
  const invites = new Map<string, ParsedInvitation>();
  const pairs = new Map<string, string>(); // creator|campaign -> invite_id
  const usedCreators = new Set<string>();
  const campaignMeta = new Map<string, { deliverables: Set<string> }>();
  for (const { rowNumber: r, values: v } of invitationsSheet.rows) {
    let rowOk = true;
    const inviteId = str(v.invite_id).toUpperCase();
    const creatorId = str(v.creator_id);
    const campaign = str(v.campaign).replace(/\s+/g, ' ');
    const product = str(v.product ?? null) || null;
    const deliverables = str(v.deliverables);
    const manager = str(v.manager_email).toLowerCase();
    if (!inviteId) { err(I, r, 'invite_id', 'Invitation ID is empty.', 'Enter a unique invitation ID such as INV-001.'); rowOk = false; }
    else if (!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(inviteId)) { err(I, r, 'invite_id', `Invitation ID "${inviteId}" contains spaces or symbols.`, 'Use the format INV-001.'); rowOk = false; }
    else if (invites.has(inviteId)) { err(I, r, 'invite_id', `Invitation ID "${inviteId}" appears more than once.`, 'Give every invitation its own ID.'); rowOk = false; }
    else if (ctx.existingInviteIds.has(inviteId)) { err(I, r, 'invite_id', `Invitation ID "${inviteId}" was already used in an earlier upload.`, 'Use a new invitation ID; IDs are never reused so email threads stay unambiguous.'); rowOk = false; }
    if (!creatorId) { err(I, r, 'creator_id', 'Creator ID is empty.', 'Enter the creator_id from the Creators sheet.'); rowOk = false; }
    else if (!creators.has(creatorId)) { err(I, r, 'creator_id', `Creator "${creatorId}" is not on the Creators sheet.`, `Add ${creatorId} to the Creators sheet or correct the ID.`); rowOk = false; }
    if (!campaign) { err(I, r, 'campaign', 'Campaign name is empty.', 'Enter the campaign name, e.g. Glow Serum Launch.'); rowOk = false; }
    else {
      const st = ctx.existingCampaigns.get(campaign.toLowerCase());
      if (st) {
        err(I, r, 'campaign', `Campaign "${campaign}" has already been ${st === 'COMPLETED' ? 'completed' : 'started'} in an earlier upload.`, 'Use a new campaign name (for example add the month) so a finished campaign is not processed twice.');
        rowOk = false;
      }
    }
    if (!deliverables) { err(I, r, 'deliverables', 'Deliverables are empty.', 'Describe what the creator should post, e.g. 1 Reel and 2 Stories.'); rowOk = false; }
    const iso = v.post_deadline == null ? null : toIsoDate(v.post_deadline);
    if (v.post_deadline == null) { err(I, r, 'post_deadline', 'Posting deadline is empty.', 'Enter a date in YYYY-MM-DD format.'); rowOk = false; }
    else if (!iso) { err(I, r, 'post_deadline', `"${str(v.post_deadline)}" is not a valid date.`, 'Use the YYYY-MM-DD format, e.g. 2026-12-15.'); rowOk = false; }
    else if (iso < ctx.today) { err(I, r, 'post_deadline', `Posting deadline ${iso} is in the past.`, 'Set a future posting date.'); rowOk = false; }
    if (!manager) { err(I, r, 'manager_email', 'Manager email is empty.', 'Enter the email of the brand manager who receives escalations and the summary.'); rowOk = false; }
    else if (!isEmail(manager)) { err(I, r, 'manager_email', `"${manager}" is not a valid email address.`, 'Correct the manager\'s email address.'); rowOk = false; }
    if (creatorId && campaign) {
      const key = `${creatorId}|${campaign.toLowerCase()}`;
      if (pairs.has(key)) {
        err(I, r, 'creator_id', `Creator ${creatorId} is invited to "${campaign}" twice (also ${pairs.get(key)}).`, 'Keep one invitation per creator per campaign.'); rowOk = false;
      } else pairs.set(key, inviteId || `row ${r}`);
    }
    if (campaign) {
      const m = campaignMeta.get(campaign.toLowerCase()) ?? { deliverables: new Set() };
      if (deliverables) m.deliverables.add(deliverables);
      campaignMeta.set(campaign.toLowerCase(), m);
    }
    if (creatorId) usedCreators.add(creatorId);
    if (rowOk && inviteId) invites.set(inviteId, { invite_id: inviteId, creator_id: creatorId, campaign, product, deliverables, post_deadline: iso!, manager_email: manager });
  }
  for (const [id, c] of creators) {
    if (c && !usedCreators.has(id)) warn(S, null, 'creator_id', `Creator ${id} has no invitation and will not be contacted.`, 'No action needed if this is intentional.');
  }

  const validCreators = [...creators.values()].filter(Boolean);
  report.creators = validCreators;
  report.invitations = [...invites.values()].sort((a, b) => a.invite_id.localeCompare(b.invite_id, 'en', { numeric: true }));
  const byId = new Map(validCreators.map((c) => [c.creator_id, c]));
  for (const inv of report.invitations) {
    const c = byId.get(inv.creator_id);
    if (c && ctx.suppressedEmails.has(c.email)) {
      report.summary.suppressedInvitations.push(inv.invite_id);
      warn(I, null, 'creator_id', `${inv.invite_id}: ${c.name} (${c.email}) has opted out of Glowleaf emails.`, 'They will not be contacted; this invitation will be reported as DECLINED.');
    }
  }
  report.summary.creatorCount = validCreators.length;
  report.summary.invitationCount = report.invitations.length;
  report.summary.campaigns = [...new Set(report.invitations.map((i) => i.campaign))];
  report.summary.totalStandardFees = report.invitations.reduce((s, i) => s + (byId.get(i.creator_id)?.standard_fee ?? 0), 0);
  report.summary.totalMaxFees = report.invitations.reduce((s, i) => s + (byId.get(i.creator_id)?.max_fee ?? 0), 0);
  report.summary.managerEmails = [...new Set(report.invitations.map((i) => i.manager_email))];
  report.ok = !issues.some((i) => i.severity === 'error') && report.invitations.length > 0;
  if (!report.ok) { report.creators = []; report.invitations = []; } // never partially process
  return report;
}

export function issuesToCsv(issues: Issue[]) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = ['Severity,Sheet,Row,Column,Problem,Recommended correction'];
  for (const i of issues) lines.push([i.severity.toUpperCase(), i.sheet, i.row ?? '', i.column ?? '', i.problem, i.fix].map((x) => esc(String(x))).join(','));
  return lines.join('\r\n');
}
