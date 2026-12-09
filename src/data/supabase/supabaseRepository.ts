import { createClient, FunctionsHttpError, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, type AppStateStatus } from 'react-native';
import type { BroadcastInput, NewComplaintInput } from '../../domain/engine';
import { DomainError } from '../../domain/engine';
import type {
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
import { LIMITS, type RegisterInput } from '../../domain/validation';
import type { KeyValueStore } from '../localRepository';
import type { Repository } from '../repository';
import { readUpload } from './readUpload';
import {
  toBroadcast,
  toComplaint,
  toMessage,
  toNotification,
  toUser,
  usernameToEmail,
  type ApiAction,
  type BroadcastRow,
  type ComplaintRow,
  type MessageRow,
  type NotificationRow,
  type ProfileRow,
} from './rows';

const BUCKET = 'media';
const SIGNED_URL_SECONDS = 60 * 60 * 6;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  webm: 'video/webm',
};

function fileType(d: AttachmentDraft): { ext: string; mime: string } {
  const m = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(d.uri);
  const ext = m ? m[1].toLowerCase() : '';
  if (MIME[ext]) return { ext, mime: MIME[ext] };
  return d.kind === 'video' ? { ext: 'mp4', mime: 'video/mp4' } : { ext: 'jpg', mime: 'image/jpeg' };
}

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

  /** Replaces storage paths with short lived links the phone can open. */
  private async sign<T extends { attachments?: Attachment[] }>(items: T[]): Promise<T[]> {
    const now = Date.now();
    const need = new Set<string>();
    for (const it of items)
      for (const a of it.attachments ?? []) {
        const hit = this.signed.get(a.uri);
        if (!hit || hit.expires < now + 60_000) need.add(a.uri);
      }
    if (need.size > 0) {
      const { data } = await this.client.storage.from(BUCKET).createSignedUrls([...need], SIGNED_URL_SECONDS);
      for (const r of data ?? [])
        if (r.signedUrl && r.path) this.signed.set(r.path, { url: r.signedUrl, expires: now + SIGNED_URL_SECONDS * 1000 });
    }
    return items.map((it) =>
      it.attachments && it.attachments.length > 0
        ? { ...it, attachments: it.attachments.map((a) => ({ ...a, uri: this.signed.get(a.uri)?.url ?? a.uri })) }
        : it,
    );
  }

  /** Uploads picked files to uploads/<user>/ and returns drafts that point at the stored paths. */
  private async upload(userId: string, drafts: AttachmentDraft[] = []): Promise<AttachmentDraft[]> {
    if (drafts.length > LIMITS.attachmentsMax) throw new DomainError(`Add up to ${LIMITS.attachmentsMax} photos or videos`);
    const done: AttachmentDraft[] = [];
    try {
      for (const d of drafts) {
        const { ext, mime } = fileType(d);
        const bytes = await readUpload(d.uri);
        if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new DomainError('This video is too large. Please record a shorter one.');
        const path = `uploads/${userId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
        const { error } = await this.client.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
        if (error) throw new DomainError('Could not upload the photo or video. Check your internet and try again.');
        done.push({ ...d, uri: path });
      }
    } catch (e) {
      await this.discard(done);
      throw e;
    }
    return done;
  }

  private async discard(list: AttachmentDraft[]) {
    if (list.length) await this.client.storage.from(BUCKET).remove(list.map((d) => d.uri));
  }

  private async withUploads<T>(userId: string, drafts: AttachmentDraft[] | undefined, fn: (paths: AttachmentDraft[]) => Promise<T>) {
    const uploaded = await this.upload(userId, drafts);
    try {
      return await fn(uploaded);
    } catch (e) {
      await this.discard(uploaded);
      throw e;
    }
  }

  // ---------- Auth and people ----------

  private async profile(id: string): Promise<PublicUser | null> {
    const rows = await this.rows<ProfileRow>(this.client.from('profiles').select('*').eq('id', id).limit(1));
    return rows[0] ? toUser(rows[0]) : null;
  }

  async login(username: string, password: string) {
    const name = username.trim();
    if (!name || !password) throw new DomainError('Enter your username and password');
    const { data, error } = await this.client.auth.signInWithPassword({ email: usernameToEmail(name), password });
    if (error || !data.user) {
      if (error && /fetch|network/i.test(error.message)) throw new DomainError('No internet connection. Please try again.');
      throw new DomainError('Wrong username or password');
    }
    const me = await this.profile(data.user.id);
    if (!me) {
      await this.client.auth.signOut();
      throw new DomainError('This account is not set up. Please contact GIA.');
    }
    this.startRealtime();
    return me;
  }

  async register(input: RegisterInput) {
    await this.call<PublicUser>('register', input as unknown as Record<string, unknown>);
    return this.login(input.username, input.password);
  }

  async currentUser() {
    const { data } = await this.client.auth.getSession();
    if (!data.session) return null;
    try {
      const me = await this.profile(data.session.user.id);
      if (me) this.startRealtime();
      return me;
    } catch {
      return null;
    }
  }

  async logout() {
    await this.stopRealtime();
    await this.client.auth.signOut();
    this.signed.clear();
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (newPassword.length < LIMITS.passwordMin)
      throw new DomainError(`Use at least ${LIMITS.passwordMin} characters`, 'newPassword');
    const me = await this.profile(userId);
    if (!me) throw new DomainError('Please sign in again');
    const check = await this.client.auth.signInWithPassword({ email: usernameToEmail(me.username), password: currentPassword });
    if (check.error) throw new DomainError('Current password is wrong', 'currentPassword');
    const { error } = await this.client.auth.updateUser({ password: newPassword });
    if (error) throw new DomainError(error.message);
  }

  setRole(actorId: string, userId: string, role: Exclude<Role, 'admin'>) {
    return this.afterWrite(this.call<void>('setRole', { userId, role }));
  }

  async savePushToken(_userId: string, token: string, platform: string) {
    await this.call('savePushToken', { token, platform });
  }

  async removePushToken(token: string) {
    await this.call('removePushToken', { token });
  }

  async getUser(id: string) {
    return this.profile(id);
  }

  async listUsers() {
    return (await this.rows<ProfileRow>(this.client.from('profiles').select('*').order('name'))).map(toUser);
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

  async createComplaint(actorId: string, input: NewComplaintInput) {
    const c = await this.withUploads(actorId, input.attachments, (attachments) =>
      this.call<Complaint>('createComplaint', { input: { ...input, attachments } }),
    );
    this.emit();
    return (await this.sign([c]))[0];
  }

  joinComplaint(_actorId: string, complaintId: string) {
    return this.afterWrite(this.call<Complaint>('joinComplaint', { complaintId }));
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

  async sendMessage(actorId: string, complaintId: string, text: string, attachments?: AttachmentDraft[]) {
    const m = await this.withUploads(actorId, attachments, (paths) =>
      this.call<Message>('sendMessage', { complaintId, text, attachments: paths }),
    );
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
