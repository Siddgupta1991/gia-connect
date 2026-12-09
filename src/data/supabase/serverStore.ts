/** The `Store` port backed by Supabase with the service role. Used only inside the api Edge Function. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppNotification } from '../../domain/types';
import type { Changes, MediaLink, Store, UploadTicket } from './apiCore';
import { r2Presign, type R2Config } from './s3presign';
import {
  fromAccountEvent,
  fromBroadcast,
  fromComplaint,
  fromMessage,
  fromNotification,
  fromUser,
  fromUserPrivate,
  toComplaint,
  toMessage,
  toNotification,
  toUser,
  type ComplaintRow,
  type MessageRow,
  type NotificationRow,
  type PrivateRow,
  type ProfileRow,
} from './rows';

const BUCKET = 'media';
const READ_SECONDS = 60 * 60;
const UPLOAD_SECONDS = 10 * 60;

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

/**
 * Files go to Cloudflare R2 when `r2` is given (no download fees, 10 GB free), otherwise to Supabase Storage.
 * Paths are the same in both, so switching only affects where new files go; see the README before switching.
 */
export function serverStore(db: SupabaseClient, opts: { r2?: R2Config | null } = {}): Store {
  const r2 = opts.r2 ?? null;
  return {
    async profiles() {
      const [pub, priv] = await Promise.all([
        db.from('profiles').select('*').then(check) as Promise<ProfileRow[]>,
        db.from('profile_private').select('*').then(check) as Promise<PrivateRow[]>,
      ]);
      const byId = new Map(priv.map((p) => [p.id, p]));
      return pub.map((r) => toUser(r, byId.get(r.id)));
    },
    async complaint(id) {
      const rows = check(await db.from('complaints').select('*').eq('id', id).limit(1)) as ComplaintRow[];
      return rows[0] ? toComplaint(rows[0]) : null;
    },
    async allComplaints() {
      return (check(await db.from('complaints').select('*')) as ComplaintRow[]).map(toComplaint);
    },
    async complaintsByIds(ids) {
      if (ids.length === 0) return [];
      return (check(await db.from('complaints').select('*').in('id', ids)) as ComplaintRow[]).map(toComplaint);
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
      if (ch.usersUpsert.length) {
        check(await db.from('profiles').upsert(ch.usersUpsert.map(fromUser)));
        const live = ch.usersUpsert.filter((u) => u.status !== 'deleted');
        if (live.length) check(await db.from('profile_private').upsert(live.map(fromUserPrivate)));
      }
      if (ch.privateDelete.length) check(await db.from('profile_private').delete().in('id', ch.privateDelete));
      if (ch.accountEventsInsert.length)
        check(await db.from('account_events').insert(ch.accountEventsInsert.map(fromAccountEvent)));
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
    async mediaLinks(paths) {
      if (paths.length === 0) return [];
      const rows = check(
        await db.from('media_objects').select('path,complaint_id,message_id,owner_id').in('path', paths),
      ) as { path: string; complaint_id: string; message_id: string | null; owner_id: string }[];
      return rows.map((r): MediaLink => ({ path: r.path, complaintId: r.complaint_id, messageId: r.message_id, ownerId: r.owner_id }));
    },

    // ----- Files -----
    async signUploads(files) {
      return Promise.all(
        files.map(async (f): Promise<UploadTicket> => {
          if (r2) return { path: f.path, url: await r2Presign(r2, 'PUT', f.path, UPLOAD_SECONDS), headers: { 'Content-Type': f.mime } };
          const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(f.path);
          if (error || !data) throw new Error(error?.message ?? 'Could not prepare the upload');
          return { path: f.path, url: data.signedUrl, headers: { 'Content-Type': f.mime, 'x-upsert': 'false' } };
        }),
      );
    },
    async signReads(paths) {
      const out: Record<string, string> = {};
      if (r2) {
        await Promise.all(paths.map(async (p) => (out[p] = await r2Presign(r2, 'GET', p, READ_SECONDS))));
        return out;
      }
      const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, READ_SECONDS);
      for (const r of data ?? []) if (r.signedUrl && r.path) out[r.path] = r.signedUrl;
      return out;
    },
    async removeMedia(paths) {
      if (paths.length === 0) return;
      if (r2) {
        await Promise.all(
          paths.map(async (p) => {
            try {
              await fetch(await r2Presign(r2, 'DELETE', p, 300), { method: 'DELETE' });
            } catch {
              // a leftover file costs little; never fail the request for it
            }
          }),
        );
        return;
      }
      await db.storage.from(BUCKET).remove(paths);
    },

    // ----- Auth -----
    async createAuthUser(email, password) {
      const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) throw new Error(error?.message ?? 'Could not create the account');
      return data.user.id;
    },
    async updateAuthUser(id, changes) {
      const { error } = await db.auth.admin.updateUserById(id, {
        ...(changes.email ? { email: changes.email, email_confirm: true } : {}),
        ...(changes.password ? { password: changes.password } : {}),
      });
      if (error) throw new Error(error.message);
    },
    async deleteAuthUser(id) {
      await db.auth.admin.deleteUser(id);
    },
    async verifyPassword(userId, password) {
      return (check(await db.rpc('check_password', { uid: userId, pw: password })) as boolean) === true;
    },
    async revokeSessions(userId) {
      check(await db.rpc('revoke_sessions', { uid: userId }));
    },

    // ----- Push -----
    async savePushToken(userId, token, platform) {
      check(
        await db.from('push_tokens').upsert({ token, user_id: userId, platform, updated_at: new Date().toISOString() }),
      );
    },
    async removePushToken(token) {
      check(await db.from('push_tokens').delete().eq('token', token));
    },
    async removePushTokensOf(userId) {
      check(await db.from('push_tokens').delete().eq('user_id', userId));
    },
    random() {
      return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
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
