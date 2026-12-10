import { describe, expect, it } from 'vitest';
import * as A from '../src/domain/accounts';
import { displayName } from '../src/domain/labels';
import { seedDb, testCtx } from './helpers';

const input: A.StaffInput = { name: 'Sunita Rao', email: 'Sunita@Example.com', mobile: '98765 43210', industryName: 'GIA Office', role: 'moderator' };

describe('sub-admins', () => {
  it('admin creates an active sub-admin who must change the password', () => {
    const db = seedDb();
    const u = A.createStaffAccount(db, testCtx(), 'u_admin', input);
    expect(u).toMatchObject({ role: 'moderator', status: 'approved', mustChangePassword: true, email: 'sunita@example.com', mobile: '9876543210', membershipNo: '' });
    expect(db.accountEvents.find((e) => e.userId === u.id)?.detail).toBe('Created by Vijay Gaur as Sub-admin');
    expect(displayName(u)).toBe('Sunita Rao (GIA Office)');
  });

  it('two staff accounts without membership numbers do not clash, but email and mobile must be unique', () => {
    const db = seedDb();
    const ctx = testCtx();
    A.createStaffAccount(db, ctx, 'u_admin', input);
    A.createStaffAccount(db, ctx, 'u_admin', { ...input, email: 'b@example.com', mobile: '9876543211', role: 'admin' });
    expect(() => A.createStaffAccount(db, ctx, 'u_admin', { ...input, mobile: '9876543212' })).toThrow(/email already exists/);
    expect(() => A.createStaffAccount(db, ctx, 'u_admin', { ...input, email: 'c@example.com' })).toThrow(/mobile number already exists/);
  });

  it('only admins create them, and required fields are checked', () => {
    const db = seedDb();
    const ctx = testCtx();
    expect(() => A.createStaffAccount(db, ctx, 'u_moderator', input)).toThrow();
    expect(() => A.createStaffAccount(db, ctx, 'u_admin', { ...input, industryName: ' ' })).toThrow(/company/);
    expect(() => A.createStaffAccount(db, ctx, 'u_admin', { ...input, role: 'member' as never })).toThrow(/role/);
  });

  it('a sub-admin can edit the profile without membership, plot or address, and the admin can remove the role', () => {
    const db = seedDb();
    const ctx = testCtx();
    const u = A.createStaffAccount(db, ctx, 'u_admin', input);
    expect(A.updateProfile(db, ctx, u.id, { name: 'Sunita R. Rao' }).user.name).toBe('Sunita R. Rao');
    A.setRole(db, ctx, 'u_admin', u.id, 'member');
    expect(u.role).toBe('member');
    expect(db.accountEvents.some((e) => e.userId === u.id && e.detail === 'Sub-admin to Member')).toBe(true);
  });
});
