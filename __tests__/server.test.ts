import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, runAction, type Changes, type Store } from '../src/data/supabase/apiCore';
import type { AppNotification, Complaint, Message, PublicUser, Role } from '../src/domain/types';
import { testCtx } from './helpers';

/** In-memory stand-in for Supabase, applying commits the way serverStore does. */
function memoryServer() {
  const s = {
    users: [] as PublicUser[],
    complaints: [] as Complaint[],
    messages: [] as Message[],
    notifications: [] as AppNotification[],
    broadcasts: 0,
    media: [] as { path: string; complaintId: string; messageId: string | null }[],
    removed: [] as string[],
    tokens: new Map<string, string>(),
    nextNumber: 101,
    auth: new Map<string, string>(),
  };
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  const store: Store = {
    profiles: async () => clone(s.users),
    complaint: async (id) => clone(s.complaints.find((c) => c.id === id) ?? null),
    allComplaints: async () => clone(s.complaints),
    messagesOf: async (id) => clone(s.messages.filter((m) => m.complaintId === id)),
    notification: async (id) => clone(s.notifications.find((n) => n.id === id) ?? null),
    unreadNotifications: async (u) => clone(s.notifications.filter((n) => n.toUserId === u && !n.readAt)),
    nextComplaintNumber: async () => s.nextNumber++,
    setNextComplaintNumber: async (n) => {
      s.nextNumber = n;
    },
    async commit(ch: Changes) {
      s.users.push(...clone(ch.usersInsert));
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
    removeMedia: async (paths) => {
      s.removed.push(...paths);
    },
    async createAuthUser(username) {
      if (s.auth.has(username)) throw new Error('exists');
      const id = `auth_${username}`;
      s.auth.set(username, id);
      return id;
    },
    deleteAuthUser: async (id) => {
      for (const [k, v] of s.auth) if (v === id) s.auth.delete(k);
    },
    setRole: async (id: string, role: Role) => {
      s.users.find((u) => u.id === id)!.role = role;
    },
    savePushToken: async (u, t) => {
      s.tokens.set(t, u);
    },
    removePushToken: async (t) => {
      s.tokens.delete(t);
    },
  };
  return { s, store };
}

let srv: ReturnType<typeof memoryServer>;
const ctx = testCtx();
const run = (action: Parameters<typeof runAction>[2], actor: string | null, p: Record<string, unknown> = {}) =>
  runAction(srv.store, ctx, action, actor, p, { seedSecretOk: true });
const id = (username: string) => `auth_${username}`;

beforeEach(async () => {
  srv = memoryServer();
  await run('seedDemo', null);
});

describe('seeding a new project', () => {
  it('creates the six demo accounts and remaps every id', () => {
    expect(srv.s.users).toHaveLength(6);
    expect(srv.s.users.find((u) => u.username === 'admin')?.role).toBe('admin');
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
  it('registers members only and rejects taken usernames', async () => {
    const r = await run('register', null, {
      name: 'Neha Jain', mobile: '9812345678', industryName: 'Jain Foods', plotNo: '9', username: 'neha', password: 'secret1',
    });
    expect((r.data as PublicUser).role).toBe('member');
    await expect(
      run('register', null, { name: 'X Y', mobile: '9812345678', industryName: 'A', plotNo: '1', username: 'ADMIN', password: 'secret1' }),
    ).rejects.toThrow(/already taken/);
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
