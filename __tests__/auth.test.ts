import { describe, expect, it } from 'vitest';
import { LocalRepository, memoryStore } from '../src/data/localRepository';
import type { RegisterInput } from '../src/domain/validation';
import { testCtx } from './helpers';

const input: RegisterInput = {
  name: 'Priya Singh',
  email: 'priya@example.com',
  mobile: '9876543210',
  industryName: 'Singh Textiles',
  designation: 'owner',
  membershipNo: 'GIA-55',
  plotNo: '55',
  address: 'Plot 55, Sector C, Govindpura, Bhopal',
  password: 'secret12',
  photoUri: 'file:///photo.jpg',
  consent: true,
};
const ADMIN = 'admin@users.gia-connect.app';

async function fresh() {
  const repo = new LocalRepository(memoryStore(), testCtx());
  await repo.init();
  return repo;
}

describe('sign in and sign up', () => {
  it('signs in by email (any case) and rejects a wrong password', async () => {
    const repo = await fresh();
    expect((await repo.login('Admin@Users.GIA-connect.app ', 'Admin@123')).role).toBe('admin');
    expect((await repo.login('member@users.gia-connect.app', 'Member@123')).role).toBe('member');
    await expect(repo.login('member@users.gia-connect.app', 'wrong')).rejects.toThrow('Wrong email or password');
  });

  it('new accounts are pending members and never expose passwords', async () => {
    const repo = await fresh();
    const u = await repo.register({ ...input, role: 'admin' } as RegisterInput);
    expect(u.role).toBe('member');
    expect(u.status).toBe('pending');
    expect(u.photoUri).toBe('file:///photo.jpg');
    expect('password' in u).toBe(false);
  });

  it('requires every field, a photo, consent and a proper password', async () => {
    const repo = await fresh();
    await expect(repo.register({ ...input, mobile: '123' })).rejects.toThrow(/10 digit/);
    await expect(repo.register({ ...input, password: 'abcdefgh' })).rejects.toThrow(/number/);
    await expect(repo.register({ ...input, photoUri: null })).rejects.toThrow(/photo/i);
    await expect(repo.register({ ...input, consent: false })).rejects.toThrow(/agree/i);
    await expect(repo.register({ ...input, address: 'Bhopal' })).rejects.toThrow(/address/i);
    await expect(repo.register({ ...input, membershipNo: '' })).rejects.toThrow(/membership/i);
  });

  it('allows one account per email, mobile and membership number', async () => {
    const repo = await fresh();
    await expect(repo.register({ ...input, email: ADMIN.toUpperCase() })).rejects.toThrow(/email already/);
    await expect(repo.register({ ...input, mobile: '+91 98000 00001' })).rejects.toThrow(/mobile number already/);
    await expect(repo.register({ ...input, membershipNo: 'gia demo 1' })).rejects.toThrow(/membership number is already/);
  });
});

describe('approval and what pending people see', () => {
  it('pending people see no complaints and cannot raise one until approved', async () => {
    const repo = await fresh();
    const p = await repo.register(input);
    expect(await repo.listComplaints(p.id)).toEqual([]);
    const draft = { category: 'other' as const, subCategory: 'General issue', location: 'Gate 5', description: 'Street light is off', attachments: [] };
    await expect(repo.createComplaint(p.id, draft)).rejects.toThrow(/waiting for approval/);
    const admin = await repo.login(ADMIN, 'Admin@123');
    expect((await repo.listUsers()).some((u) => u.id === p.id && u.status === 'pending')).toBe(true);
    await repo.approveMember(admin.id, p.id);
    expect((await repo.createComplaint(p.id, draft)).number).toBeGreaterThan(100);
    const history = await repo.accountHistory(admin.id, p.id);
    expect(history.map((e) => e.kind)).toEqual(['approved', 'registered']);
  });

  it('members do not see pending people or others’ contact details', async () => {
    const repo = await fresh();
    const p = await repo.register(input);
    await repo.login('member4@users.gia-connect.app', 'Member@123');
    const people = await repo.listUsers();
    expect(people.some((u) => u.id === p.id)).toBe(false);
    const stranger = people.find((u) => u.name === 'Sunita Verma')!; // no shared complaint
    expect(stranger.mobile).toBe('');
    expect(stranger.industryName).toBe('Verma Plastics');
    expect(people.find((u) => u.role === 'admin')!.mobile).toBe('9800000001'); // shares complaint 104
    // but someone who shares a complaint with them shows their number
    const me = await repo.login('member@users.gia-connect.app', 'Member@123');
    const mod = (await repo.listUsers()).find((u) => u.role === 'moderator')!;
    expect(mod.mobile).toBe('9800000003');
    expect((await repo.getUser(me.id))!.email).toBe('member@users.gia-connect.app');
  });
});

describe('roles, handover and passwords', () => {
  it('hands over admin and keeps at least one admin', async () => {
    const repo = await fresh();
    const admin = await repo.login(ADMIN, 'Admin@123');
    const next = (await repo.listUsers()).find((u) => u.name === 'Sunita Verma')!;
    await expect(repo.stepDown(admin.id, 'Admin@123')).rejects.toThrow(/only admin/);
    await expect(repo.handOverAdmin(admin.id, next.id, 'nope')).rejects.toThrow(/password is wrong/);
    await repo.handOverAdmin(admin.id, next.id, 'Admin@123');
    expect((await repo.getUser(next.id))!.role).toBe('admin');
    expect((await repo.getUser(admin.id))!.role).toBe('member');
  });

  it('a temporary password works once and must be changed', async () => {
    const repo = await fresh();
    const admin = await repo.login(ADMIN, 'Admin@123');
    const member = (await repo.listUsers()).find((u) => u.name === 'Anil Sharma')!;
    const temp = await repo.resetMemberPassword(admin.id, member.id);
    const me = await repo.login('member@users.gia-connect.app', temp);
    expect(me.mustChangePassword).toBe(true);
    await expect(repo.changePassword(me.id, temp, temp)).rejects.toThrow(/different/);
    await repo.changePassword(me.id, temp, 'fresh1234');
    expect((await repo.login('member@users.gia-connect.app', 'fresh1234')).mustChangePassword).toBe(false);
  });

  it('deleting an account signs out and frees the email', async () => {
    const repo = await fresh();
    const me = await repo.login('member4@users.gia-connect.app', 'Member@123');
    await repo.deleteAccount(me.id, 'Member@123');
    expect(await repo.currentUser()).toBeNull();
    await expect(repo.login('member4@users.gia-connect.app', 'Member@123')).rejects.toThrow();
    await repo.register({ ...input, email: 'member4@users.gia-connect.app' });
  });

  it('reset demo data restores the seed', async () => {
    const repo = await fresh();
    await repo.register(input);
    await repo.resetDemoData();
    await repo.login(ADMIN, 'Admin@123');
    expect((await repo.listUsers()).some((u) => u.email === 'priya@example.com')).toBe(false);
  });
});
