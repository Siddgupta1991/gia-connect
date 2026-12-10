import { createClient, FunctionsHttpError, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, type AppStateStatus } from 'react-native';
import type { BroadcastInput, NewComplaintInput } from '../../domain/engine';
import { DomainError } from '../../domain/engine';
import type { ProfileChanges, StaffInput } from '../../domain/accounts';
import type {
  AccountEvent,
  AppNotification,
  Attachment,
  AttachmentDraft,
  Broadcast,
  CategoryId,
  Complaint,
  Message,
  PublicUser,
  Role,
  Severity,
  Status,
} from '../../domain/types';
import { LIMITS, normEmail, validatePassword, type RegisterInput } from '../../domain/validation';
import type { KeyValueStore } from '../localRepository';
import type { Repository } from '../repository';
import type { UploadTicket } from './apiCore';
import { prepareUpload } from './readUpload';
import {
  toAccountEvent,
  toBroadcast,
  toComplaint,
  toMessage,
  toNotification,
  toUser,
  type AccountEventRow,
  type ApiAction,
  type BroadcastRow,
  type ComplaintRow,
  type MessageRow,
  type NotificationRow,
  type PrivateRow,
  type ProfileRow,
} from './rows';
import { AVATAR_MAX_WIDTH, PHOTO_MAX_WIDTH } from './uploadTypes';

/** Viewing links from the server last an hour; renew a few minutes early. */
const LINK_SECONDS = 60 * 60;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** The online backend. Reads go straight to Postgres (Row Level Security decides what each person sees). Writes go through the `api` Edge Function. */
export class SupabaseRepository implements Repository {
  readonly mode = 'online' as const;
  readonly client: SupabaseClient;
  private listeners = new Set<() => void>();
  private channel: RealtimeChannel | null = null;
  private emitTimer: ReturnType<typeof setTimeout> | null = null;
  private signed = new Map<string, { url: string; expires: number }>();
  /** Signed in, so live updates are wanted whenever the app is on screen. */
  private wantLive = false;
  private onScreen = AppState.currentState !== 'background';

  constructor(url: string, key: string, storage: KeyValueStore) {
    this.client = createClient(url, key, {
      auth: { storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    });
    // Free the live connection while the app is in the background (the plan allows 200 at once),
    // and reconnect and refresh as soon as the member comes back. Pushes still arrive meanwhile.
    AppState.addEventListener('change', (s) => this.onAppState(s));
  }

  private onAppState(state: AppStateStatus) {
    if (state === 'active' && !this.onScreen) {
      this.onScreen = true;
      this.client.auth.startAutoRefresh();
      if (this.wantLive) {
        this.openChannel();
        this.emit(); // catch up on anything that changed while away
      }
    } else if (state === 'background' && this.onScreen) {
      this.onScreen = false;
      this.client.auth.stopAutoRefresh();
      void this.closeChannel();
    }
  }

  async init() {
    const { data } = await this.client.auth.getSession();
    if (data.session) this.startRealtime();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  /** Several changes often arrive together; refresh once. */
  private emitSoon() {
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emit();
    }, 250);
  }

  private startRealtime() {
    this.wantLive = true;
    if (this.onScreen) this.openChannel();
  }

  private async stopRealtime() {
    this.wantLive = false;
    await this.closeChannel();
  }

  /** Whether a live connection is open now. For tests and diagnostics. */
  get liveConnected() {
    return this.channel !== null;
  }

  private openChannel() {
    if (this.channel) return;
    this.channel = this.client
      .channel('gia-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'complaints' }, () => this.emitSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => this.emitSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => this.emitSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => this.emitSoon())
      .subscribe();
  }

  private async closeChannel() {
    const ch = this.channel;
    this.channel = null;
    if (ch) await this.client.removeChannel(ch).catch(() => undefined);
    // removeChannel closes the socket once no channels are left, but not if unsubscribing failed (offline).
    if (this.client.getChannels().length === 0) void this.client.realtime.disconnect();
  }

  /** Calls the api function. Server rule errors come back as readable messages. */
  private async call<T>(action: ApiAction, payload: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.functions.invoke('api', { body: { action, payload } });
    if (error) {
      if (error instanceof FunctionsHttpError) {
        let body: { error?: string; field?: string } = {};
        try {
          body = await error.context.json();
        } catch {
          // not JSON
        }
        throw new DomainError(body.error ?? 'Something went wrong. Please try again.', body.field);
      }
      throw new DomainError('No internet connection. Please try again.');
    }
    return (data as { data: T }).data;
  }

  private async afterWrite<T>(p: Promise<T>): Promise<T> {
    const r = await p;
    this.emit(); // show our own change at once; realtime covers everyone else
    return r;
  }

  private async rows<T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
    const { data, error } = await q;
    if (error) throw new DomainError(navigatorMessage(error.message));
    return data ?? [];
  }

  // ---------- Media ----------

  /** Viewing links for stored paths, from the server, which checks who may see each file. Cached. */
  private async links(paths: string[]): Promise<void> {
    const now = Date.now();
    const need = [...new Set(paths)].filter((p) => {
      const hit = this.signed.get(p);
      return p && !p.includes('://') && (!hit || hit.expires < now + 5 * 60_000);
    });
    for (let i = 0; i < need.length; i += 300) {
      const got = await this.call<Record<string, string>>('mediaUrls', { paths: need.slice(i, i + 300) }).catch(() => ({}));
      for (const [path, url] of Object.entries(got)) this.signed.set(path, { url, expires: now + LINK_SECONDS * 1000 });
    }
  }

  /** Replaces storage paths with short lived links the phone can open. */
  private async sign<T extends { attachments?: Attachment[] }>(items: T[]): Promise<T[]> {
    await this.links(items.flatMap((it) => (it.attachments ?? []).map((a) => a.uri)));
    return items.map((it) =>
      it.attachments && it.attachments.length > 0
        ? { ...it, attachments: it.attachments.map((a) => ({ ...a, uri: this.signed.get(a.uri)?.url ?? a.uri })) }
        : it,
    );
  }

  async photoUrl(path: string | null) {
    if (!path) return null;
    await this.links([path]);
    return this.signed.get(path)?.url ?? null;
  }

  /**
   * Makes photos smaller, asks the server for one-time upload links, and uploads.
   * Returns the stored paths. Profile photos go to avatars/<me>/, complaint media to uploads/<me>/.
   */
  private async upload(kind: 'avatar' | 'media', files: AttachmentDraft[]): Promise<string[]> {
    if (files.length === 0) return [];
    if (files.length > LIMITS.attachmentsMax) throw new DomainError(`Add up to ${LIMITS.attachmentsMax} photos, videos or voice notes`);
    let prepared;
    try {
      prepared = await Promise.all(files.map((f) => prepareUpload(f, kind === 'avatar' ? AVATAR_MAX_WIDTH : PHOTO_MAX_WIDTH)));
    } catch {
      throw new DomainError('Could not read the photo or video. Please pick it again.');
    }
    if (prepared.some((p) => p.bytes.byteLength > MAX_UPLOAD_BYTES))
      throw new DomainError('This video is too large. Please record a shorter one.');
    const tickets = await this.call<UploadTicket[]>('uploadUrls', { files: prepared.map((p) => ({ kind, mime: p.mime })) });
    await Promise.all(
      tickets.map(async (t, i) => {
        let ok = false;
        try {
          const res = await fetch(t.url, { method: 'PUT', headers: t.headers, body: prepared[i].bytes });
          ok = res.ok;
        } catch {
          ok = false;
        }
        if (!ok) throw new DomainError('Could not upload the photo or video. Check your internet and try again.');
      }),
    );
    return tickets.map((t) => t.path);
  }

  private async uploadDrafts(drafts: AttachmentDraft[] = []): Promise<AttachmentDraft[]> {
    const paths = await this.upload('media', drafts);
    return drafts.map((d, i) => ({ ...d, uri: paths[i] }));
  }

  // ---------- Sign in and own account ----------

  private async profile(id: string): Promise<PublicUser | null> {
    const [pub, priv] = await Promise.all([
      this.rows<ProfileRow>(this.client.from('profiles').select('*').eq('id', id).limit(1)),
      this.rows<PrivateRow>(this.client.from('profile_private').select('*').eq('id', id).limit(1)),
    ]);
    return pub[0] ? toUser(pub[0], priv[0]) : null;
  }

  async login(email: string, password: string) {
    const address = normEmail(email);
    if (!address || !password) throw new DomainError('Enter your email and password');
    const { data, error } = await this.client.auth.signInWithPassword({ email: address, password });
    if (error || !data.user) {
      if (error && /fetch|network/i.test(error.message)) throw new DomainError('No internet connection. Please try again.');
      throw new DomainError('Wrong email or password');
    }
    const me = await this.profile(data.user.id);
    if (!me || me.status === 'deleted') {
      await this.client.auth.signOut({ scope: 'local' });
      throw new DomainError('This account is not set up. Please contact the GIA office.');
    }
    this.startRealtime();
    return me;
  }

  async register(input: RegisterInput) {
    const { photoUri, ...rest } = input;
    await this.call<PublicUser>('register', { ...rest, photoUri: null, consent: input.consent });
    const me = await this.login(input.email, input.password);
    if (!photoUri) return me;
    try {
      return (await this.updateProfile(me.id, { photoUri })).user;
    } catch {
      return me; // the account exists; the waiting screen asks for the photo again
    }
  }

  async currentUser() {
    const { data } = await this.client.auth.getSession();
    if (!data.session) return null;
    try {
      const me = await this.profile(data.session.user.id);
      if (me && me.status !== 'deleted') {
        this.startRealtime();
        return me;
      }
      return null;
    } catch {
      return null;
    }
  }

  async logout() {
    await this.stopRealtime();
    await this.client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    this.signed.clear();
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const err = validatePassword(newPassword);
    if (err) throw new DomainError(err, 'newPassword');
    const me = await this.profile(userId);
    if (!me?.email) throw new DomainError('Please sign in again');
    // The server checks the current password, saves the new one and signs out every phone ...
    await this.call<void>('changePassword', { currentPassword, newPassword });
    // ... so sign in again here with the new password.
    const { error } = await this.client.auth.signInWithPassword({ email: me.email, password: newPassword });
    if (error) throw new DomainError('Password changed. Please sign in again.');
    this.emit();
  }

  async requestPasswordReset(email: string) {
    const address = normEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new DomainError('Enter the email of your account', 'email');
    const { error } = await this.client.auth.resetPasswordForEmail(address);
    if (error) {
      if (/fetch|network/i.test(error.message)) throw new DomainError('No internet connection. Please try again.');
      if (/rate|seconds/i.test(error.message)) throw new DomainError('Please wait a minute before asking for another code.');
      // Other errors are not shown, so nobody can test which emails have accounts.
    }
  }

  async resetPassword(email: string, code: string, newPassword: string) {
    const err = validatePassword(newPassword);
    if (err) throw new DomainError(err, 'newPassword');
    const token = code.replace(/\D/g, '');
    if (token.length !== 6) throw new DomainError('Enter the 6 digit code from the email', 'code');
    const { data, error } = await this.client.auth.verifyOtp({ email: normEmail(email), token, type: 'recovery' });
    if (error || !data.session) throw new DomainError('This code is wrong or has expired. Ask for a new one.', 'code');
    const upd = await this.client.auth.updateUser({ password: newPassword });
    if (upd.error) throw new DomainError(/same|different/i.test(upd.error.message) ? 'Choose a different password' : 'Could not save the new password. Please try again.', 'newPassword');
    await this.client.auth.signOut({ scope: 'others' }).catch(() => undefined); // lost phone: sign it out
    const me = await this.profile(data.session.user.id);
    if (!me || me.status === 'deleted') {
      await this.client.auth.signOut({ scope: 'local' });
      throw new DomainError('This account is closed');
    }
    this.startRealtime();
    return me;
  }

  async updateProfile(_userId: string, changes: ProfileChanges) {
    const next: ProfileChanges = { ...changes };
    if (changes.photoUri) {
      const [path] = await this.upload('avatar', [{ kind: 'image', uri: changes.photoUri, width: 0, height: 0, durationMs: null }]);
      next.photoUri = path;
    }
    return this.afterWrite(this.call<{ user: PublicUser; waiting: boolean }>('updateProfile', { changes: next }));
  }

  async deleteAccount(_userId: string, password: string) {
    await this.call<void>('deleteAccount', { password });
    await this.logout();
  }

  // ---------- People ----------

  async getUser(id: string) {
    return this.profile(id);
  }

  async listUsers() {
    const [pub, priv] = await Promise.all([
      this.rows<ProfileRow>(this.client.from('profiles').select('*').order('name')),
      this.rows<PrivateRow>(this.client.from('profile_private').select('*')),
    ]);
    const byId = new Map(priv.map((p) => [p.id, p]));
    return pub.map((r) => toUser(r, byId.get(r.id)));
  }

  // ---------- Admin ----------

  approveMember(_actorId: string, userId: string) {
    return this.afterWrite(this.call<void>('approveMember', { userId }));
  }

  rejectMember(_actorId: string, userId: string, reason: string) {
    return this.afterWrite(this.call<void>('rejectMember', { userId, reason }));
  }

  suspendMember(_actorId: string, userId: string, reason: string) {
    return this.afterWrite(this.call<void>('suspendMember', { userId, reason }));
  }

  reactivateMember(_actorId: string, userId: string) {
    return this.afterWrite(this.call<void>('reactivateMember', { userId }));
  }

  setRole(_actorId: string, userId: string, role: Role) {
    return this.afterWrite(this.call<void>('setRole', { userId, role }));
  }

  handOverAdmin(_actorId: string, userId: string, password: string) {
    return this.afterWrite(this.call<void>('handOverAdmin', { userId, password }));
  }

  stepDown(_actorId: string, password: string) {
    return this.afterWrite(this.call<void>('stepDown', { password }));
  }

  createStaff(_actorId: string, input: StaffInput) {
    return this.afterWrite(this.call<{ user: PublicUser; password: string }>('createStaff', { input }));
  }

  resetMemberPassword(_actorId: string, userId: string) {
    return this.afterWrite(this.call<string>('resetMemberPassword', { userId }));
  }

  decideProfileChange(_actorId: string, userId: string, approve: boolean) {
    return this.afterWrite(this.call<void>('decideProfileChange', { userId, approve }));
  }

  async accountHistory(_actorId: string, userId: string): Promise<AccountEvent[]> {
    const rows = await this.rows<AccountEventRow>(
      this.client.from('account_events').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
    );
    return rows.map(toAccountEvent);
  }

  async savePushToken(_userId: string, token: string, platform: string) {
    await this.call('savePushToken', { token, platform });
  }

  async removePushToken(token: string) {
    await this.call('removePushToken', { token });
  }

  // ---------- Complaints ----------

  async listComplaints(_viewerId: string) {
    const rows = await this.rows<ComplaintRow>(this.client.from('complaints').select('*').order('updated_at', { ascending: false }));
    return this.sign(rows.map(toComplaint));
  }

  async getComplaint(_viewerId: string, complaintId: string) {
    const rows = await this.rows<ComplaintRow>(this.client.from('complaints').select('*').eq('id', complaintId).limit(1));
    return rows[0] ? (await this.sign([toComplaint(rows[0])]))[0] : null;
  }

  findSimilar(_viewerId: string, category: CategoryId, location: string) {
    return this.call<Complaint[]>('findSimilar', { category, location });
  }

  locationSuggestions() {
    return this.call<string[]>('locationSuggestions');
  }

  async createComplaint(_actorId: string, input: NewComplaintInput) {
    const attachments = await this.uploadDrafts(input.attachments);
    const c = await this.call<Complaint>('createComplaint', { input: { ...input, attachments } });
    this.emit();
    return (await this.sign([c]))[0];
  }

  joinComplaint(_actorId: string, complaintId: string) {
    return this.afterWrite(this.call<Complaint>('joinComplaint', { complaintId }));
  }

  async removePerson(_actorId: string, complaintId: string, userId: string) {
    await this.afterWrite(this.call<null>('removePerson', { complaintId, userId }));
  }

  addPeople(_actorId: string, complaintId: string, userIds: string[]) {
    return this.afterWrite(this.call<number>('addPeople', { complaintId, userIds }));
  }

  setSeverity(_actorId: string, complaintId: string, severity: Severity) {
    return this.afterWrite(this.call<void>('setSeverity', { complaintId, severity }));
  }

  changeStatus(_actorId: string, complaintId: string, to: Status) {
    return this.afterWrite(this.call<void>('changeStatus', { complaintId, to }));
  }

  reopenComplaint(_actorId: string, complaintId: string, reason: string) {
    return this.afterWrite(this.call<void>('reopenComplaint', { complaintId, reason }));
  }

  resolveComplaint(_actorId: string, complaintId: string) {
    return this.afterWrite(this.call<void>('resolveComplaint', { complaintId }));
  }

  // ---------- Chat ----------

  async listMessages(_viewerId: string, complaintId: string) {
    const rows = await this.rows<MessageRow>(
      this.client.from('messages').select('*').eq('complaint_id', complaintId).order('created_at'),
    );
    return this.sign(rows.map(toMessage));
  }

  async sendMessage(_actorId: string, complaintId: string, text: string, attachments?: AttachmentDraft[]) {
    const paths = await this.uploadDrafts(attachments);
    const m = await this.call<Message>('sendMessage', { complaintId, text, attachments: paths });
    this.emit();
    return (await this.sign([m]))[0];
  }

  // ---------- Notifications ----------

  async listNotifications(userId: string) {
    const rows = await this.rows<NotificationRow>(
      this.client.from('notifications').select('*').eq('to_user_id', userId).order('created_at', { ascending: false }).limit(300),
    );
    return rows.map(toNotification) as AppNotification[];
  }

  markRead(_userId: string, notificationId: string) {
    return this.afterWrite(this.call<void>('markRead', { notificationId }));
  }

  markAllRead(_userId: string) {
    return this.afterWrite(this.call<void>('markAllRead'));
  }

  countRecipients(_actorId: string, input: BroadcastInput) {
    return this.call<number>('countRecipients', { input });
  }

  sendBroadcast(_actorId: string, input: BroadcastInput) {
    return this.afterWrite(this.call<Broadcast>('sendBroadcast', { input }));
  }

  async listBroadcasts(_actorId: string) {
    const rows = await this.rows<BroadcastRow>(this.client.from('broadcasts').select('*').order('created_at', { ascending: false }));
    return rows.map(toBroadcast);
  }

  async broadcastReaders(_actorId: string, broadcastId: string) {
    const rows = await this.rows<{ to_user_id: string }>(
      this.client.from('notifications').select('to_user_id').eq('broadcast_id', broadcastId).not('read_at', 'is', null),
    );
    return rows.map((r) => r.to_user_id);
  }

  async resetDemoData() {
    throw new DomainError('Demo reset is not available on the shared server');
  }
}

function navigatorMessage(raw: string): string {
  return /fetch|network/i.test(raw) ? 'No internet connection. Please try again.' : 'Could not load data. Please try again.';
}
