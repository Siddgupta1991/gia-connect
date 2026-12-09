import { describe, expect, it } from 'vitest';
import * as E from '../src/domain/engine';
import { canViewComplaint } from '../src/domain/visibility';
import { seedDb, testCtx } from './helpers';

const input = {
  category: 'water' as const,
  subCategory: 'Pipe leakage',
  location: 'Gate 5 pump house',
  description: 'Water pipe burst near the pump house',
  attachments: [],
  geo: null,
};

describe('admins and moderators can raise complaints too', () => {
  it('admin raises a complaint and is its complainant', () => {
    const db = seedDb();
    const ctx = testCtx();
    const c = E.createComplaint(db, ctx, 'u_admin', input);
    expect(c.createdBy).toBe('u_admin');
    expect(c.participantIds).toEqual(['u_admin']);
    // Only one admin in the seed, and nobody is told about their own action.
    expect(db.notifications.filter((n) => n.complaintId === c.id)).toHaveLength(0);
    // Members not in it cannot see it.
    expect(canViewComplaint(db.users.find((u) => u.id === 'u_member')!, c)).toBe(false);
  });

  it('a second admin is told when an admin raises one', () => {
    const db = seedDb();
    const ctx = testCtx();
    db.users.find((u) => u.id === 'u_member3')!.role = 'admin';
    const c = E.createComplaint(db, ctx, 'u_admin', input);
    expect(db.notifications.filter((n) => n.complaintId === c.id).map((n) => n.toUserId)).toEqual(['u_member3']);
  });

  it('admin adds a moderator, who fixes it, and the admin confirms', () => {
    const db = seedDb();
    const ctx = testCtx();
    const c = E.createComplaint(db, ctx, 'u_admin', input);
    E.addPeople(db, ctx, 'u_admin', c.id, ['u_moderator']);
    E.changeStatus(db, ctx, 'u_moderator', c.id, 'in_progress');
    E.changeStatus(db, ctx, 'u_moderator', c.id, 'fixed');
    const ask = db.notifications.find((n) => n.complaintId === c.id && n.title.startsWith('Please confirm'));
    expect(ask?.toUserId).toBe('u_admin');
    E.resolveComplaint(db, ctx, 'u_admin', c.id);
    expect(db.complaints.find((x) => x.id === c.id)?.status).toBe('resolved');
  });

  it('moderator raises a complaint; admins are told and can see it', () => {
    const db = seedDb();
    const ctx = testCtx();
    const c = E.createComplaint(db, ctx, 'u_moderator', input);
    expect(c.createdBy).toBe('u_moderator');
    expect(db.notifications.filter((n) => n.complaintId === c.id).map((n) => n.toUserId)).toEqual(['u_admin']);
    expect(canViewComplaint(db.users.find((u) => u.id === 'u_admin')!, c)).toBe(true);
    expect(canViewComplaint(db.users.find((u) => u.id === 'u_member')!, c)).toBe(false);
  });
});
