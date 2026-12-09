import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, runAction, type Changes, type MediaLink, type Store } from '../src/data/supabase/apiCore';
import type { AccountEvent, AppNotification, Complaint, Message, PublicUser } from '../src/domain/types';
import { testCtx } from './helpers';

/** In-memory stand-in for Supabase, applying commits the way serverStore does. */
function memoryServer() {
  const s = {
    users: [] as PublicUser[],
    complaints: [] as Complaint[],
    messages: [] as Message[],
    notifications: [] as AppNotification[],
    events: [] as AccountEvent[],
    broadcasts: 0,
    media: [] as MediaLink[],
    removed: [] as string[],
    tokens: new Map<string, string>(),
    nextNumber: 101,
    auth: new Map<string, { id: string; password: string }>(), // email -> account
    revoked: [] as string[],
  };
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  const store: Store = {
    profiles: async () => clone(s.users),
    complaint: async (id) => clone(s.complaints.find((c) => c.id === id) ?? null),
    allComplaints: async () => clone(s.complaints),
    complaintsByIds: async (ids) => clone(s.complaints.filter((c) => ids.includes(c.id))),
    messagesOf: async (id) => clone(s.messages.filter((m) => m.complaintId === id)),
    notification: async (id) => clone(s.notifications.find((n) => n.id === id) ?? null),
    unreadNotifications: async (u) => clone(s.notifications.filter((n) => n.toUserId === u && !n.readAt)),
    nextComplaintNumber: async () => s.nextNumber++,
    setNextComplaintNumber: async (n) => {
      s.nextNumber = n;
    },
    async commit(ch: Changes) {
      for (const u of clone(ch.usersUpsert)) {
        const i = s.users.findIndex((x) => x.id === u.id);
        if (i >= 0) s.users[i] = u;
        else s.users.push(u);
      }
      s.events.push(...clone(ch.accountEventsInsert));
      for (const c of clone(ch.complaints)) {
        const i = s.complaints.findIndex((x) => x.id === c.id);
        if (i >= 0) s.complaints[i] = c;
        else s.complaints.push(c);
      }
      s.messages = s.messages.filter((m) => !ch.messagesDelete.includes(m.id));
      s.media = s.media.filter((m) => !m.messageId || !ch.messagesDelete.includes(m.messageId));
      s.messages.push(...clone(ch.messagesInsert));
      s.broadcasts += ch.broadcastsInsert.length;
      s.notifications.push(...clone(ch.notificationsInsert));
      for (const r of ch.notificationsRead) s.notifications.find((n) => n.id === r.id)!.readAt = r.readAt;
      s.media.push(...ch.mediaInsert);
    },
    mediaLinks: async (paths) => clone(s.media.filter((m) => paths.includes(m.path))),
    signUploads: async (files) => files.map((f) => ({ path: f.path, url: `https://upload/${f.path}`, headers: {} })),
    signReads: async (paths) => Object.fromEntries(paths.map((p) => [p, `https://read/${p}`])),
    removeMedia: async (paths) => {
      s.removed.push(...paths);
    },
    async createAuthUser(email, password) {
      if (s.auth.has(email)) throw new Error('exists');
      const id = `auth_${email.split('@')[0]}`;
      s.auth.set(email, { id, password });
      return id;
    },
    async updateAuthUser(id, changes) {
      const entry = [...s.auth].find(([, v]) => v.id === id);
      if (!entry) throw new Error('missing');
      if (changes.password) entry[1].password = changes.password;
      if (changes.email) {
        if (s.auth.has(changes.email)) throw new Error('exists');
        s.auth.delete(entry[0]);
        s.auth.set(changes.email, entry[1]);
      }
    },
    deleteAuthUser: async (id) => {
      for (const [k, v] of s.auth) if (v.id === id) s.auth.delete(k);
    },
    verifyPassword: async (id, pw) => [...s.auth.values()].some((v) => v.id === id && v.password === pw),
    revokeSessions: async (id) => {
      s.revoked.push(id);
    },
    savePushToken: async (u, t) => {
      s.tokens.set(t, u);
    },
    removePushToken: async (t) => {
      s.tokens.delete(t);
    },
    removePushTokensOf: async (u) => {
      for (const [t, v] of s.tokens) if (v === u) s.tokens.delete(t);
    },
    random: () => 0.5,
  };
  return { s, store };
}

let srv: ReturnType<typeof memoryServer>;
const ctx = testCtx();
const run = (action: Parameters<typeof runAction>[2], actor: string | null, p: Record<string, unknown> = {}) =>
  runAction(srv.store, ctx, action, actor, p, { seedSecretOk: true });
const id = (username: string) => `auth_${username}`;
const newMember = {
  name: 'Neha Jain',
  email: 'neha@example.com',
  mobile: '9812345678',
  industryName: 'Jain Foods',
  designation: 'owner',
  membershipNo: 'GIA-77',
  plotNo: '9',
  address: 'Plot 9, Sector B, Govindpura, Bhopal',
  password: 'secret12',
  photoUri: null,
  consent: true,
};

beforeEach(async () => {
  srv = memoryServer();
  await run('seedDemo', null);
});

describe('seeding a new project', () => {
  it('creates the six demo accounts and remaps every id', () => {
    expect(srv.s.users).toHaveLength(6);
    expect(srv.s.users.find((u) => u.email === 'admin@users.gia-connect.app')?.role).toBe('admin');
    expect(srv.s.complaints).toHaveLength(6);
    const c101 = srv.s.complaints.find((c) => c.number === 101)!;
    expect(c101.createdBy).toBe(id('member'));
    expect(c101.participantIds).toContain(id('moderator'));
    expect(srv.s.messages.every((m) => srv.s.complaints.some((c) => c.id === m.complaintId))).toBe(true);
    expect(srv.s.nextNumber).toBe(107);
  });

  it('refuses to run again once accounts exist', async () => {
    await expect(run('seedDemo', null)).rejects.toThrow(/already has users/);
  });
});

describe('server rules match the app', () => {
  it('registers pending members only and rejects a taken email, mobile or membership number', async () => {
    const r = await run('register', null, { ...newMember, role: 'admin' });
    const u = r.data as PublicUser;
    expect(u.role).toBe('member');
    expect(u.status).toBe('pending');
    expect(u.id).toBe(id('neha'));
    expect('password' in u).toBe(false);
    // the admin hears about it, with the right id
    expect(r.notifications.map((n) => n.toUserId)).toEqual([id('admin')]);
    expect(srv.s.events.map((e) => [e.userId, e.kind])).toEqual([[id('neha'), 'registered']]);
    await expect(run('register', null, { ...newMember, mobile: '9898989898', membershipNo: 'X1', email: 'NEHA@example.com' })).rejects.toThrow(/email already/);
    await expect(run('register', null, { ...newMember, email: 'b@example.com', membershipNo: 'X1', mobile: '+91 98123 45678' })).rejects.toThrow(/mobile number already/);
    await expect(run('register', null, { ...newMember, email: 'b@example.com', mobile: '9898989898', membershipNo: 'gia 77' })).rejects.toThrow(/membership number is already/);
    await expect(run('register', null, { ...newMember, email: 'c@example.com', mobile: '9797979797', membershipNo: 'GIA-88', consent: false })).rejects.toThrow(/agree/i);
  });

  it('needs a signed in user for everything else', async () => {
    await expect(run('markAllRead', null)).rejects.toBeInstanceOf(ApiError);
  });

  it('creates a complaint with the next number and notifies admins, not the actor', async () => {
    const r = await run('createComplaint', id('member2'), {
      input: { category: 'other', subCategory: 'General issue', location: 'Gate 5', description: 'Light is off for a week now', attachments: [] },
    });
    const c = r.data as Complaint;
    expect(c.number).toBe(107);
    expect(r.notifications.map((n) => n.toUserId)).toEqual([id('admin')]);
  });

  it('keeps GPS for people in the complaint but hides it in "similar reports"', async () => {
    const geo = { lat: 23.2541, lng: 77.4512, accuracyM: 9 };
    const r = await run('createComplaint', id('member2'), {
      input: { category: 'water', subCategory: 'Pipe leakage', location: 'Plot 77 gate', description: 'Pipe burst near the gate', attachments: [], geo },
    });
    expect((r.data as Complaint).geo).toEqual(geo);
    const similar = await run('findSimilar', id('member3'), { category: 'water', location: 'Plot 77 gate' });
    const list = similar.data as Complaint[];
    expect(list).toHaveLength(1);
    expect(list[0].geo).toBeNull();
  });

  it('a moderator cannot act on a complaint they are not part of', async () => {
    const c102 = srv.s.complaints.find((c) => c.number === 102)!;
    await expect(run('changeStatus', id('moderator'), { complaintId: c102.id, to: 'in_progress' })).rejects.toThrow(/not found/);
  });

  it('only accepts attachments from the uploader’s own folder', async () => {
    const c101 = srv.s.complaints.find((c) => c.number === 101)!;
    const photo = { kind: 'image', width: 1, height: 1, durationMs: null };
    await expect(
      run('sendMessage', id('member'), { complaintId: c101.id, text: '', attachments: [{ ...photo, uri: `uploads/${id('admin')}/a.jpg` }] }),
    ).rejects.toThrow(/could not be found/);
    const ok = await run('sendMessage', id('member'), {
      complaintId: c101.id, text: '', attachments: [{ ...photo, uri: `uploads/${id('member')}/a.jpg` }],
    });
    expect((ok.data as Message).attachments).toHaveLength(1);
    expect(srv.s.media).toEqual([{ path: `uploads/${id('member')}/a.jpg`, complaintId: c101.id, messageId: (ok.data as Message).id, ownerId: id('member') }]);
  });

  it('confirming a fix deletes the chat rows and its files', async () => {
    const c101 = srv.s.complaints.find((c) => c.number === 101)!;
    await run('sendMessage', id('member'), {
      complaintId: c101.id, text: 'proof', attachments: [{ kind: 'image', uri: `uploads/${id('member')}/fix.jpg`, width: 1, height: 1, durationMs: null }],
    });
    await run('resolveComplaint', id('member'), { complaintId: c101.id });
    expect(srv.s.messages.filter((m) => m.complaintId === c101.id)).toHaveLength(0);
    expect(srv.s.complaints.find((c) => c.id === c101.id)!.chatDeleted).toBe(true);
    expect(srv.s.removed).toEqual([`uploads/${id('member')}/fix.jpg`]);
  });

  it('marks only the caller’s notifications as read', async () => {
    const mine = srv.s.notifications.find((n) => n.toUserId === id('member') && !n.readAt)!;
    const other = srv.s.notifications.find((n) => n.toUserId !== id('member') && !n.readAt)!;
    await run('markRead', id('member'), { notificationId: other.id });
    expect(srv.s.notifications.find((n) => n.id === other.id)!.readAt).toBeNull();
    await run('markAllRead', id('member'));
    expect(srv.s.notifications.find((n) => n.id === mine.id)!.readAt).not.toBeNull();
  });

  it('lets only the admin send broadcasts and change roles', async () => {
    const input = { title: 'Water cut', body: 'No water on Sunday', audience: 'everyone' };
    await expect(run('sendBroadcast', id('member'), { input })).rejects.toThrow(/Only the admin/);
    await expect(run('countRecipients', id('member'), { input })).rejects.toThrow(/Only the admin/);
    const r = await run('sendBroadcast', id('admin'), { input });
    expect(r.notifications).toHaveLength(5);
    await expect(run('setRole', id('member'), { userId: id('member2'), role: 'moderator' })).rejects.toThrow(/Only the admin/);
    await run('setRole', id('admin'), { userId: id('member2'), role: 'moderator' });
    expect(srv.s.users.find((u) => u.id === id('member2'))!.role).toBe('moderator');
  });

  it('suggests joining similar complaints without exposing their media', async () => {
    const r = await run('findSimilar', id('member4'), { category: 'road', location: 'gate 2 MAIN road' });
    const list = r.data as Complaint[];
    expect(list.map((c) => c.number).sort()).toEqual([101, 102]);
    expect(list.every((c) => (c.attachments ?? []).length === 0)).toBe(true);
  });

  it('accepts only Expo push tokens', async () => {
    await expect(run('savePushToken', id('member'), { token: 'hello' })).rejects.toThrow(/push token/);
    await run('savePushToken', id('member'), { token: 'ExponentPushToken[abc123]', platform: 'android' });
    expect(srv.s.tokens.get('ExponentPushToken[abc123]')).toBe(id('member'));
  });
});

describe('accounts on the server', () => {
  const user = (u: string) => srv.s.users.find((x) => x.id === id(u))!;
  const avatar = (u: string) => `avatars/${id(u)}/me.jpg`;

  async function pendingNeha() {
    await run('register', null, newMember);
    return id('neha');
  }

  it('a pending member can only add a photo, not raise complaints', async () => {
    const neha = await pendingNeha();
    await expect(
      run('createComplaint', neha, { input: { category: 'other', subCategory: 'General issue', location: 'Gate 5', description: 'Light is off for a week', attachments: [] } }),
    ).rejects.toThrow(/waiting for approval/);
    await expect(run('uploadUrls', neha, { files: [{ kind: 'media', mime: 'image/jpeg' }] })).rejects.toThrow(/waiting for approval/);
    const t = await run('uploadUrls', neha, { files: [{ kind: 'avatar', mime: 'image/jpeg' }] });
    const [ticket] = t.data as { path: string }[];
    expect(ticket.path.startsWith(`avatars/${neha}/`)).toBe(true);
    await expect(run('updateProfile', neha, { changes: { photoUri: `avatars/${id('admin')}/x.jpg` } })).rejects.toThrow(/photo could not be found/);
    await run('updateProfile', neha, { changes: { photoUri: ticket.path } });
    expect(user('neha').photoUri).toBe(ticket.path);
  });

  it('the admin approves with a photo; members cannot approve', async () => {
    const neha = await pendingNeha();
    await expect(run('approveMember', id('admin'), { userId: neha })).rejects.toThrow(/not added a photo/);
    await run('updateProfile', neha, { changes: { photoUri: avatar('neha') } });
    await expect(run('approveMember', id('member'), { userId: neha })).rejects.toThrow(/Only the admin/);
    const r = await run('approveMember', id('admin'), { userId: neha });
    expect(user('neha').status).toBe('approved');
    expect(user('neha').approvedBy).toBe(id('admin'));
    expect(r.notifications.map((n) => n.toUserId)).toEqual([neha]);
  });

  it('rejecting or suspending signs the person out everywhere; suspended people are locked out', async () => {
    const neha = await pendingNeha();
    await run('rejectMember', id('admin'), { userId: neha, reason: 'Not a member' });
    expect(user('neha').status).toBe('rejected');
    expect(srv.s.revoked).toContain(neha);
    await run('suspendMember', id('admin'), { userId: id('member2'), reason: 'Dues' });
    expect(srv.s.revoked).toContain(id('member2'));
    await expect(run('sendMessage', id('member2'), { complaintId: srv.s.complaints[0].id, text: 'hi' })).rejects.toThrow(/suspended/);
    await run('reactivateMember', id('admin'), { userId: id('member2') });
    expect(user('member2').status).toBe('approved');
  });

  it('hands over admin with the password and never leaves zero admins', async () => {
    await expect(run('handOverAdmin', id('admin'), { userId: id('member2'), password: 'wrong' })).rejects.toThrow(/password is wrong/);
    await expect(run('stepDown', id('admin'), { password: 'Admin@123' })).rejects.toThrow(/only admin/);
    await run('handOverAdmin', id('admin'), { userId: id('member2'), password: 'Admin@123' });
    expect(user('member2').role).toBe('admin');
    expect(user('admin').role).toBe('member');
    expect(srv.s.events.filter((e) => e.kind === 'admin_handover')).toHaveLength(2);
    // co-admin, then the new admin can step down because another admin remains
    await run('setRole', id('member2'), { userId: id('member3'), role: 'admin' });
    await run('stepDown', id('member2'), { password: 'Member@123' });
    expect(srv.s.users.filter((u) => u.role === 'admin').map((u) => u.id)).toEqual([id('member3')]);
    // the old admin lost admin rights
    await expect(run('approveMember', id('admin'), { userId: id('member4') })).rejects.toThrow(/Only the admin/);
  });

  it('a temporary password must be changed; changing it signs out every phone', async () => {
    const r = await run('resetMemberPassword', id('admin'), { userId: id('member') });
    const temp = r.data as string;
    expect(temp).toMatch(/^[A-Z]{4}[2-9]{4}$/);
    expect(user('member').mustChangePassword).toBe(true);
    expect(srv.s.revoked).toContain(id('member'));
    await expect(run('changePassword', id('member'), { currentPassword: 'Member@123', newPassword: 'newpass99' })).rejects.toThrow(/Current password is wrong/);
    await expect(run('changePassword', id('member'), { currentPassword: temp, newPassword: 'short' })).rejects.toThrow();
    await run('changePassword', id('member'), { currentPassword: temp, newPassword: 'newpass99' });
    expect(user('member').mustChangePassword).toBe(false);
    expect(srv.s.auth.get('member@users.gia-connect.app')!.password).toBe('newpass99');
  });

  it('company and membership changes wait for the admin; other edits save at once', async () => {
    const r = await run('updateProfile', id('member'), { changes: { industryName: 'Sharma Auto Parts', plotNo: '12-C' } });
    expect((r.data as { waiting: boolean }).waiting).toBe(true);
    expect(user('member').plotNo).toBe('12-C');
    expect(user('member').industryName).toBe('Sharma Auto Components');
    expect(user('member').pendingIndustryName).toBe('Sharma Auto Parts');
    expect(r.notifications.map((n) => n.toUserId)).toEqual([id('admin')]);
    await run('decideProfileChange', id('admin'), { userId: id('member'), approve: true });
    expect(user('member').industryName).toBe('Sharma Auto Parts');
    expect(user('member').pendingIndustryName).toBeNull();
  });

  it('changing email moves the sign-in email too, unless it is taken', async () => {
    await expect(run('updateProfile', id('member'), { changes: { email: 'admin@users.gia-connect.app' } })).rejects.toThrow(/email already/);
    await run('updateProfile', id('member'), { changes: { email: 'anil@example.com' } });
    expect(srv.s.auth.has('anil@example.com')).toBe(true);
    expect(user('member').email).toBe('anil@example.com');
  });

  it('deleting an account keeps complaints but removes contact details, photo and sign-in', async () => {
    await run('updateProfile', id('member'), { changes: { photoUri: avatar('member') } });
    await run('savePushToken', id('member'), { token: 'ExponentPushToken[m1]', platform: 'android' });
    await expect(run('deleteAccount', id('member'), { password: 'nope' })).rejects.toThrow(/password is wrong/);
    await run('deleteAccount', id('member'), { password: 'Member@123' });
    const u = user('member');
    expect(u.status).toBe('deleted');
    expect(u.name).toBe('Deleted member');
    expect(u.mobile).toBe('');
    expect(srv.s.auth.has('member@users.gia-connect.app')).toBe(false);
    expect(srv.s.removed).toContain(avatar('member'));
    expect(srv.s.tokens.size).toBe(0);
    expect(srv.s.complaints.some((c) => c.createdBy === id('member'))).toBe(true);
    // the email is free again
    await run('register', null, { ...newMember, email: 'member@users.gia-connect.app', mobile: '9800000002', membershipNo: 'GIA-DEMO-2' });
  });

  it('the only admin cannot delete their account', async () => {
    await expect(run('deleteAccount', id('admin'), { password: 'Admin@123' })).rejects.toThrow(/only admin/);
  });

  it('gives viewing links only for files the person may see', async () => {
    const c101 = srv.s.complaints.find((c) => c.number === 101)!;
    const path = `uploads/${id('member')}/p.jpg`;
    await run('sendMessage', id('member'), { complaintId: c101.id, text: '', attachments: [{ kind: 'image', uri: path, width: 1, height: 1, durationMs: null }] });
    const own = await run('mediaUrls', id('member'), { paths: [path] });
    expect(Object.keys(own.data as object)).toEqual([path]);
    const outsider = await run('mediaUrls', id('member4'), { paths: [path, `uploads/${id('admin')}/secret.jpg`] });
    expect(outsider.data).toEqual({});
    const admin = await run('mediaUrls', id('admin'), { paths: [path] });
    expect(Object.keys(admin.data as object)).toEqual([path]);
  });
});
