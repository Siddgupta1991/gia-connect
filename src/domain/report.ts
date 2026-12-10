import { CATEGORIES, getCategory } from './categories';
import { complaintNo, SEVERITY_LABEL, STATUS_LABEL } from './labels';
import type { Complaint, PublicUser, Status } from './types';
import type { Sheet } from '../utils/xlsx';

/** The association promises a fix within this many days. */
export const RESOLVE_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const IST = 5.5 * 60 * 60 * 1000;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A month as people say it: "December 2026". `month` is 0 to 11. */
export const monthTitle = (year: number, month: number) => `${MONTHS[month]} ${year}`;

/** Year and month (0 to 11) of a moment, in India time. */
export function istMonth(iso: string): { year: number; month: number } {
  const d = new Date(Date.parse(iso) + IST);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

/** "11-12-2026 14:05" in India time. */
export function istDateTime(iso: string): string {
  const d = new Date(Date.parse(iso) + IST);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** Complaints raised in a month (India time), oldest first. */
export function complaintsInMonth(complaints: Complaint[], year: number, month: number): Complaint[] {
  return complaints
    .filter((c) => {
      const m = istMonth(c.createdAt);
      return m.year === year && m.month === month;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Whole days a complaint has been open: until it was resolved, or until now. */
export function daysOpen(c: Complaint, nowIso: string): number {
  const end = Date.parse(c.resolvedAt ?? nowIso);
  return Math.max(0, Math.floor((end - Date.parse(c.createdAt)) / DAY));
}

/** "Yes" / "No" for resolved complaints; "Overdue" or "Not yet" for open ones. */
export function withinPromise(c: Complaint, nowIso: string): string {
  const late = Date.parse(c.resolvedAt ?? nowIso) - Date.parse(c.createdAt) > RESOLVE_DAYS * DAY;
  if (c.status === 'resolved') return late ? 'No' : 'Yes';
  return late ? 'Overdue' : 'Not yet';
}

/** The monthly Excel report: every complaint raised that month, and a summary sheet. */
export function monthlyReport(complaints: Complaint[], users: PublicUser[], year: number, month: number, nowIso: string): Sheet[] {
  const list = complaintsInMonth(complaints, year, month);
  const byId = new Map(users.map((u) => [u.id, u]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? 'Removed user') : '');

  const rows = list.map((c) => {
    const by = byId.get(c.createdBy);
    const people = c.participantIds.filter((id) => id !== c.createdBy).map((id) => {
      const u = byId.get(id);
      return u ? `${u.name}${u.industryName ? ` (${u.industryName})` : ''}` : 'Removed user';
    });
    return [
      complaintNo(c.number),
      istDateTime(c.createdAt),
      by?.name ?? 'Removed user',
      by?.industryName ?? '',
      by?.mobile ?? '',
      by?.email ?? '',
      getCategory(c.category).name,
      c.subCategory,
      c.location,
      c.geo ? `https://maps.google.com/?q=${c.geo.lat.toFixed(6)},${c.geo.lng.toFixed(6)}` : '',
      c.description,
      c.severity ? SEVERITY_LABEL[c.severity] : 'Not set',
      STATUS_LABEL[c.status],
      people.join(', '),
      c.joinedByIds.length,
      c.resolvedAt ? istDateTime(c.resolvedAt) : '',
      nameOf(c.resolvedBy),
      daysOpen(c, nowIso),
      withinPromise(c, nowIso),
    ];
  });

  const complaintsSheet: Sheet = {
    name: 'Complaints',
    headers: [
      'Complaint no.',
      'Raised on',
      'Raised by',
      'Company',
      'Mobile',
      'Email',
      'Category',
      'Problem',
      'Location',
      'GPS (Google Maps)',
      'Description',
      'Severity',
      'Status',
      'People working on it',
      'Others with the same problem',
      'Resolved on',
      'Resolved by',
      'Days open',
      `Resolved within ${RESOLVE_DAYS} days`,
    ],
    rows,
    widths: [13, 17, 20, 26, 13, 26, 18, 22, 24, 30, 50, 10, 12, 36, 12, 17, 18, 10, 14],
  };

  const count = (f: (c: Complaint) => boolean) => list.filter(f).length;
  const statuses: Status[] = ['open', 'in_progress', 'fixed', 'resolved'];
  const resolved = list.filter((c) => c.status === 'resolved');
  const summary: (string | number)[][] = [
    ['Month', monthTitle(year, month)],
    ['Complaints raised', list.length],
    ...statuses.map((s) => [`Now ${STATUS_LABEL[s].toLowerCase()}`, count((c) => c.status === s)]),
    [`Resolved within ${RESOLVE_DAYS} days`, count((c) => withinPromise(c, nowIso) === 'Yes')],
    [`Resolved after ${RESOLVE_DAYS} days`, count((c) => withinPromise(c, nowIso) === 'No')],
    [`Still open after ${RESOLVE_DAYS} days`, count((c) => withinPromise(c, nowIso) === 'Overdue')],
    ['Average days to resolve', resolved.length ? Math.round((resolved.reduce((n, c) => n + daysOpen(c, nowIso), 0) / resolved.length) * 10) / 10 : ''],
    ['', ''],
    ['By category', ''],
    ...CATEGORIES.map((cat) => [cat.name, count((c) => c.category === cat.id)]).filter((r) => (r[1] as number) > 0),
    ['', ''],
    ['Report made on', istDateTime(nowIso)],
  ];

  return [complaintsSheet, { name: 'Summary', headers: ['Item', 'Value'], rows: summary, widths: [34, 22] }];
}
