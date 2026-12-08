/** The `Store` port backed by Supabase with the service role. Used only inside the api Edge Function. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppNotification, Role } from '../../domain/types';
import type { Changes, Store } from './apiCore';
import {
  fromBroadcast,
  fromComplaint,
  fromMessage,
  fromNotification,
  fromUser,
  toComplaint,
  toMessage,
  toNotification,
  toUser,
  usernameToEmail,
  type ComplaintRow,
  type MessageRow,
  type NotificationRow,
  type ProfileRow,
} from './rows';

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function serverStore(db: SupabaseClient): Store {
  return {
    async profiles() {
      return (check(await db.from('profiles').select('*')) as ProfileRow[]).map(toUser);
    },
    async complaint(id) {
      const rows = check(await db.from('complaints').select('*').eq('id', id).limit(1)) as ComplaintRow[];
      return rows[0] ? toComplaint(rows[0]) : null;
    },
    async allComplaints() {
      return (check(await db.from('complaints').select('*')) as ComplaintRow[]).map(toComplaint);
    },
    async messagesOf(complaintId) {
      const rows = check(await db.from('messages').select('*').eq('complaint_id', complaintId)) as MessageRow[];
      return rows.map(toMessage);
    },
    async notification(id) {
      const rows = check(await db.from('notifications').select('*').eq('id', id).limit(1)) as NotificationRow[];
      return rows[0] ? toNotification(rows[0]) : null;
    },
    async unreadNotifications(userId) {
      const rows = check(
        await db.from('notifications').select('*').eq('to_user_id', userId).is('read_at', null),
      ) as NotificationRow[];
      return rows.map(toNotification);
    },
    async nextComplaintNumber() {
      return check(await db.rpc('next_complaint_number')) as number;
    },
    async setNextComplaintNumber(n) {
      check(await db.rpc('set_next_complaint_number', { n }));
    },
    async commit(ch: Changes) {
      // Order matters for foreign keys.
      if (ch.usersInsert.length) check(await db.from('profiles').insert(ch.usersInsert.map(fromUser)));
      if (ch.complaints.length) check(await db.from('complaints').upsert(ch.complaints.map(fromComplaint)));
      if (ch.messagesDelete.length) check(await db.from('messages').delete().in('id', ch.messagesDelete));
      if (ch.messagesInsert.length) check(await db.from('messages').insert(ch.messagesInsert.map(fromMessage)));
      if (ch.broadcastsInsert.length) check(await db.from('broadcasts').insert(ch.broadcastsInsert.map(fromBroadcast)));
      if (ch.notificationsInsert.length)
        check(await db.from('notifications').insert(ch.notificationsInsert.map(fromNotification)));
      for (const r of ch.notificationsRead)
        check(await db.from('notifications').update({ read_at: r.readAt }).eq('id', r.id));
      if (ch.mediaInsert.length)
        check(
          await db.from('media_objects').upsert(
            ch.mediaInsert.map((m) => ({ path: m.path, complaint_id: m.complaintId, message_id: m.messageId, owner_id: m.ownerId })),
          ),
        );
    },
    async removeMedia(paths) {
      if (paths.length) await db.storage.from('media').remove(paths);
    },
    async createAuthUser(username, password) {
      const { data, error } = await db.auth.admin.createUser({
        email: usernameToEmail(username),
        password,
        email_confirm: true,
        user_metadata: { username },
      });
      if (error || !data.user) throw new Error(error?.message ?? 'Could not create the account');
      return data.user.id;
    },
    async deleteAuthUser(id) {
      await db.auth.admin.deleteUser(id);
    },
    async savePushToken(userId, token, platform) {
      check(
        await db.from('push_tokens').upsert({ token, user_id: userId, platform, updated_at: new Date().toISOString() }),
      );
    },
    async removePushToken(token) {
      check(await db.from('push_tokens').delete().eq('token', token));
    },
    async setRole(userId: string, role: Role) {
      check(await db.from('profiles').update({ role }).eq('id', userId));
    },
  };
}

/** Sends phone notifications through the Expo push service. Best effort: failures never break the request. */
export async function sendPush(db: SupabaseClient, list: AppNotification[]): Promise<void> {
  if (list.length === 0) return;
  const userIds = [...new Set(list.map((n) => n.toUserId))];
  const res = await db.from('push_tokens').select('token,user_id').in('user_id', userIds);
  const tokens = (res.data ?? []) as { token: string; user_id: string }[];
  if (tokens.length === 0) return;
  const messages = list.flatMap((n) =>
    tokens
      .filter((t) => t.user_id === n.toUserId)
      .map((t) => ({
        to: t.token,
        title: n.title,
        body: n.body,
        sound: 'default',
        channelId: 'default',
        data: { complaintId: n.complaintId, notificationId: n.id },
      })),
  );
  for (let i = 0; i < messages.length; i += 100) {
    try {
      const r = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages.slice(i, i + 100)),
      });
      const body = (await r.json()) as { data?: { status: string; details?: { error?: string } }[] };
      // Forget tokens of phones that uninstalled the app.
      const dead = (body.data ?? [])
        .map((t, j) => (t.details?.error === 'DeviceNotRegistered' ? messages[i + j].to : null))
        .filter((t): t is string => !!t);
      if (dead.length) await db.from('push_tokens').delete().in('token', dead);
    } catch {
      // Push is a bonus; the in-app alert is already saved.
    }
  }
}
