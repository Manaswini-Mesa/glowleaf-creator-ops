import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { emptyContext, validateWorkbook } from '../src/lib/excel/validate';
import { creator, invite, workbook } from './helpers';

const ctx = () => emptyContext('2026-12-01');
const errors = (r: Awaited<ReturnType<typeof validateWorkbook>>) => r.issues.filter((i) => i.severity === 'error');

describe('Excel upload validation', () => {
  it('1. accepts a valid workbook', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1), creator(2)], invitations: [invite(1), invite(2)] }), 'roster.xlsx', ctx());
    expect(errors(r)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.summary).toMatchObject({ creatorCount: 2, invitationCount: 2, campaigns: ['Glow Serum Launch'], totalStandardFees: 20000, totalMaxFees: 28000 });
  });

  it('accepts the supplied Glowleaf_Input_Template.xlsx', async () => {
    const p = 'C:/Users/Manaswini.C/Downloads/Glowleaf_Input_Template.xlsx';
    if (!fs.existsSync(p)) return;
    const r = await validateWorkbook(fs.readFileSync(p), 'Glowleaf_Input_Template.xlsx', ctx());
    expect(r.ok).toBe(true);
    expect(r.invitations[0]).toMatchObject({ invite_id: 'INV-001', creator_id: 'C001', post_deadline: '2026-12-15', manager_email: 'manager@example.com' });
    expect(r.creators[0]).toMatchObject({ email: 'riya.kapoor@example.com', standard_fee: 10000, max_fee: 14000 });
  });

  it('2. rejects a missing Creators sheet', async () => {
    const r = await validateWorkbook(await workbook({ omit: ['Creators'], invitations: [invite(1)] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)[0]).toMatchObject({ sheet: 'Creators', problem: expect.stringMatching(/missing/) });
    expect(r.invitations).toEqual([]);
  });

  it('3. rejects a missing Invitations sheet', async () => {
    const r = await validateWorkbook(await workbook({ omit: ['Invitations'], creators: [creator(1)] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r).some((e) => e.sheet === 'Invitations')).toBe(true);
  });

  it('4. rejects an invitation for a creator not on the list', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1)], invitations: [invite(1), invite(2)] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)).toContainEqual(expect.objectContaining({ sheet: 'Invitations', row: 3, column: 'creator_id' }));
  });

  it('5. rejects a creator with no email', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1, { email: null })], invitations: [invite(1)] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)).toContainEqual(expect.objectContaining({ sheet: 'Creators', row: 2, column: 'email' }));
  });

  it('6. rejects an invitation with no manager email', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1)], invitations: [invite(1, { manager_email: null })] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)).toContainEqual(expect.objectContaining({ column: 'manager_email' }));
  });

  it('7. rejects duplicate invite IDs', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1), creator(2)], invitations: [invite(1), invite(2, { invite_id: 'INV-001' })] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)).toContainEqual(expect.objectContaining({ column: 'invite_id', problem: expect.stringMatching(/more than once/) }));
  });

  it('8. rejects an invalid fee', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1, { standard_fee: '₹10,000' })], invitations: [invite(1)] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)).toContainEqual(expect.objectContaining({ column: 'standard_fee' }));
  });

  it('9. rejects max fee below standard fee', async () => {
    const r = await validateWorkbook(await workbook({ creators: [creator(1, { max_fee: 9000 })], invitations: [invite(1)] }), 'x.xlsx', ctx());
    expect(r.ok).toBe(false);
    expect(errors(r)).toContainEqual(expect.objectContaining({ column: 'max_fee', problem: expect.stringMatching(/lower than/) }));
  });

  it('rejects past dates, bad emails, duplicate creator IDs, conflicting invitations and wrong file types', async () => {
    const r = await validateWorkbook(await workbook({
      creators: [creator(1), creator(1, { email: 'other@example.com' }), creator(2, { email: 'not-an-email' })],
      invitations: [invite(1, { post_deadline: '2025-01-01' }), invite(3, { creator_id: 'C001' }), invite(4, { creator_id: 'C002', post_deadline: '15/12/2026' })],
    }), 'x.xlsx', ctx());
    const cols = errors(r).map((e) => `${e.sheet}:${e.column}`);
    expect(cols).toEqual(expect.arrayContaining(['Creators:creator_id', 'Creators:email', 'Invitations:post_deadline', 'Invitations:creator_id']));
    const f = await validateWorkbook(Buffer.from('hello'), 'roster.csv', ctx());
    expect(f.ok).toBe(false);
  });
});
