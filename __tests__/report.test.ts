import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { complaintsInMonth, istMonth, monthlyReport, withinPromise } from '../src/domain/report';
import type { Complaint } from '../src/domain/types';
import { buildXlsx, colName } from '../src/utils/xlsx';
import { seedDb } from './helpers';

const base = (over: Partial<Complaint>): Complaint => ({ ...seedDb().complaints[0], ...over });

describe('monthly report', () => {
  it('uses India time for the month', () => {
    // 31 Dec 2026, 20:00 UTC is already 1 Jan 2027 in India.
    expect(istMonth('2026-12-31T20:00:00.000Z')).toEqual({ year: 2027, month: 0 });
    const c = base({ id: 'x', createdAt: '2026-12-31T20:00:00.000Z' });
    expect(complaintsInMonth([c], 2027, 0)).toHaveLength(1);
    expect(complaintsInMonth([c], 2026, 11)).toHaveLength(0);
  });

  it('marks the 7 day promise', () => {
    const now = '2026-12-20T00:00:00.000Z';
    expect(withinPromise(base({ status: 'resolved', createdAt: '2026-12-01T00:00:00.000Z', resolvedAt: '2026-12-05T00:00:00.000Z' }), now)).toBe('Yes');
    expect(withinPromise(base({ status: 'resolved', createdAt: '2026-12-01T00:00:00.000Z', resolvedAt: '2026-12-10T00:00:00.000Z' }), now)).toBe('No');
    expect(withinPromise(base({ status: 'open', createdAt: '2026-12-01T00:00:00.000Z', resolvedAt: null }), now)).toBe('Overdue');
    expect(withinPromise(base({ status: 'open', createdAt: '2026-12-18T00:00:00.000Z', resolvedAt: null }), now)).toBe('Not yet');
  });

  it('lists each complaint of the month with the person and company', () => {
    const db = seedDb();
    const c = db.complaints[0];
    const { year, month } = istMonth(c.createdAt);
    const [sheet, summary] = monthlyReport(db.complaints, db.users, year, month, new Date().toISOString());
    const row = sheet.rows.find((r) => r[0] === `#${c.number}`)!;
    const by = db.users.find((u) => u.id === c.createdBy)!;
    expect(row[2]).toBe(by.name);
    expect(row[3]).toBe(by.industryName);
    expect(row[4]).toBe(by.mobile);
    expect(summary.rows[1]).toEqual(['Complaints raised', sheet.rows.length]);
  });

  it('builds a valid xlsx zip with escaped text', () => {
    expect([0, 25, 26, 51, 52].map(colName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
    const bytes = buildXlsx([{ name: 'Complaints', headers: ['A', 'B'], rows: [['x < y & "z"', 3], ['हिंदी', null]] }]);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']));
    const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('x &lt; y &amp; &quot;z&quot;');
    expect(xml).toContain('<v>3</v>');
    expect(xml).toContain('हिंदी');
  });
});
