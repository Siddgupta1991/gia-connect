import * as A from '../domain/accounts';
import { findSimilar, locationSuggestions } from '../domain/duplicates';
import * as E from '../domain/engine';
import type { AttachmentDraft, CategoryId, Complaint, Database, PublicUser, Role, Severity, Status, User } from '../domain/types';
import { validatePassword, type RegisterInput } from '../domain/validation';
import { canViewComplaint, personForViewer, visibleComplaints } from '../domain/visibility';
import { passThroughMediaStore, type MediaStore } from './mediaStore';
import type { Repository } from './repository';
import { buildSeed, DB_VERSION } from './seed';

/** Minimal key value storage, so tests can run without AsyncStorage. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const DB_KEY = 'gia.db.v1';
export const SESSION_KEY = 'gia.session.v1';

export function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    async getItem(k) {
      return map.get(k) ?? null;
    },
    async setItem(k, v) {
      map.set(k, v);
    },
    async removeItem(k) {
      map.delete(k);
    },
  };
}

function toPublic(u: User): PublicUser {
  const { password: _password, ...rest } = u;
  return rest;
}

const byUpdatedDesc = (a: Complaint, b: Complaint) => b.updatedAt.localeCompare(a.updatedAt);

let counter = 0;
export const defaultCtx: E.Ctx = {
  now: () => new Date().toISOString(),
  id: () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`,
};

export class LocalRepository implements Repository {
  readonly mode = 'local' as const;
  private db: Database | null = null;
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private store: KeyValueStore,
    private ctx: E.Ctx = defaultCtx,
    private media: MediaStore = passThroughMediaStore,
  ) {}

  /** Copies picked files into lasting storage. On failure, removes the copies made so far. */
  private async keepAll(drafts: AttachmentDraft[] = []): Promise<AttachmentDraft[]> {
    const kept: AttachmentDraft[] = [];
    try {
      for (const d of drafts) kept.push({ ...d, uri: await this.media.keep(d.uri) });
    } catch {
      await this.media.remove(kept.map((k) => k.uri));
      throw new E.DomainError('Could not save the photo or video. Check your phone storage and try again.');
    }
    return kept;
  }

  /** Runs a change that adds attachments. If the change is refused, the copied files are deleted again. */
  private async withKept<T>(drafts: AttachmentDraft[] | undefined, fn: (kept: AttachmentDraft[]) => Promise<T>): Promise<T> {
    E.validateAttachmentsOrThrow(drafts ?? []);
    const kept = await this.keepAll(drafts);
    try {
      return await fn(kept);
    } catch (e) {
      await this.media.remove(kept.map((k) => k.uri));
      throw e;
    }
  }

  async init() {
    if (this.db) return;
    const raw = await this.store.getItem(DB_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Database;
        if (parsed.version === DB_VERSION) {
          this.db = parsed;
          return;
        }
      } catch {
        // Corrupt data. Fall through and reseed.
      }
    }
    this.db = buildSeed();
    await this.persist();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private get data(): Database {
    if (!this.db) throw new Error('Repository not initialised');
    return this.db;
  }

  private async persist() {
    await this.store.setItem(DB_KEY, JSON.stringify(this.db));
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  /** Applies a change to a copy, saves it, then swaps it in. Writes run one at a time. */
  private mutate<T>(fn: (draft: Database) => T): Promise<T> {
    const run = async () => {
      const draft = JSON.parse(JSON.stringify(this.data)) as Database;
      const result = fn(draft);
      this.db = draft;
      await this.persist();
      this.emit();
      return result;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private user(id: string): User {
    const u = this.data.users.find((x) => x.id === id);
    if (!u) throw new E.DomainError('User not found');
    return u;
  }

  // ---------- Sign in and own account ----------

  async login(email: string, password: string) {
    const u = toPublic(A.login(this.data, email, password));
    await this.store.setItem(SESSION_KEY, u.id);
    return u;
  }

  async register(input: RegisterInput) {
    const [photo] = input.photoUri ? await this.keepAll([{ kind: 'image', uri: input.photoUri, width: 0, height: 0, durationMs: null }]) : [];
    try {
      const u = toPublic(await this.mutate((d) => A.register(d, this.ctx, { ...input, photoUri: photo?.uri ?? null })));
      await this.store.setItem(SESSION_KEY, u.id);
      return u;
    } catch (e) {
      if (photo) await this.media.remove([photo.uri]);
      throw e;
    }
  }

  async currentUser() {
    const id = await this.store.getItem(SESSION_KEY);
    const u = id ? this.data.users.find((x) => x.id === id) : undefined;
    return u && u.status !== 'deleted' ? toPublic(u) : null;
  }

  async logout() {
    await this.store.removeItem(SESSION_KEY);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const err = validatePassword(newPassword);
    if (err) throw new E.DomainError(err, 'newPassword');
    await this.mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u || u.password !== currentPassword) throw new E.DomainError('Current password is wrong', 'currentPassword');
      if (newPassword === currentPassword) throw new E.DomainError('Choose a different password', 'newPassword');
      u.password = newPassword;
      u.mustChangePassword = false;
    });
  }

  async requestPasswordReset(): Promise<void> {
    throw new E.DomainError('Password reset by email needs the online server. Ask the admin for a temporary password.');
  }

  async resetPassword(): Promise<PublicUser> {
    throw new E.DomainError('Password reset by email needs the online server.');
  }

  async updateProfile(userId: string, changes: A.ProfileChanges) {
    let kept: string | null = null;
    if (changes.photoUri) [{ uri: kept }] = await this.keepAll([{ kind: 'image', uri: changes.photoUri, width: 0, height: 0, durationMs: null }]);
    const oldPhoto = this.data.users.find((u) => u.id === userId)?.photoUri ?? null;
    try {
      const r = await this.mutate((d) => A.updateProfile(d, this.ctx, userId, { ...changes, photoUri: kept ?? changes.photoUri }));
      if (kept && oldPhoto) await this.media.remove([oldPhoto]);
      return { user: toPublic(r.user), waiting: r.waiting };
    } catch (e) {
      if (kept) await this.media.remove([kept]);
      throw e;
    }
  }

  async deleteAccount(userId: string, password: string) {
    if (this.user(userId).password !== password) throw new E.DomainError('Your password is wrong', 'password');
    const { photoUri } = await this.mutate((d) => A.deleteAccount(d, this.ctx, userId));
    if (photoUri) await this.media.remove([photoUri]);
    await this.store.removeItem(SESSION_KEY);
  }

  // ---------- People ----------

  async getUser(id: string) {
    const me = await this.currentUser();
    const u = this.data.users.find((x) => x.id === id);
    if (!u || !me) return null;
    return personForViewer(me, toPublic(u), this.data.complaints);
  }

  async listUsers() {
    const me = await this.currentUser();
    if (!me) return [];
    return this.data.users
      .map((u) => personForViewer(me, toPublic(u), this.data.complaints))
      .filter((u): u is PublicUser => u !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async photoUrl(path: string | null) {
    return path;
  }

  // ---------- Admin ----------

  async approveMember(actorId: string, userId: string) {
    await this.mutate((d) => A.approveMember(d, this.ctx, actorId, userId));
  }

  async rejectMember(actorId: string, userId: string, reason: string) {
    await this.mutate((d) => A.rejectMember(d, this.ctx, actorId, userId, reason));
  }

  async suspendMember(actorId: string, userId: string, reason: string) {
    await this.mutate((d) => A.suspendMember(d, this.ctx, actorId, userId, reason));
  }

  async reactivateMember(actorId: string, userId: string) {
    await this.mutate((d) => A.reactivateMember(d, this.ctx, actorId, userId));
  }

  async setRole(actorId: string, userId: string, role: Role) {
    await this.mutate((d) => A.setRole(d, this.ctx, actorId, userId, role));
  }

  async handOverAdmin(actorId: string, userId: string, password: string) {
    if (this.user(actorId).password !== password) throw new E.DomainError('Your password is wrong', 'password');
    await this.mutate((d) => A.handOverAdmin(d, this.ctx, actorId, userId));
  }

  async stepDown(actorId: string, password: string) {
    if (this.user(actorId).password !== password) throw new E.DomainError('Your password is wrong', 'password');
    await this.mutate((d) => A.stepDown(d, this.ctx, actorId));
  }

  async createStaff(actorId: string, input: A.StaffInput) {
    const password = A.makeTempPassword();
    const user = await this.mutate((d) => {
      const u = A.createStaffAccount(d, this.ctx, actorId, input);
      u.password = password;
      return toPublic(u);
    });
    return { user, password };
  }

  async resetMemberPassword(actorId: string, userId: string) {
    const temp = A.makeTempPassword();
    await this.mutate((d) => {
      const u = A.adminResetPassword(d, this.ctx, actorId, userId);
      u.password = temp;
    });
    return temp;
  }

  async decideProfileChange(actorId: string, userId: string, approve: boolean) {
    await this.mutate((d) => A.decideProfileChange(d, this.ctx, actorId, userId, approve));
  }

  async accountHistory(actorId: string, userId: string) {
    if (this.user(actorId).role !== 'admin') return [];
    return this.data.accountEvents.filter((e) => e.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async savePushToken() {
    // The offline demo has no server to send pushes.
  }

  async removePushToken() {}

  // ---------- Complaints ----------

  async listComplaints(viewerId: string) {
    return visibleComplaints(this.user(viewerId), this.data.complaints).sort(byUpdatedDesc);
  }

  async getComplaint(viewerId: string, complaintId: string) {
    const c = this.data.complaints.find((x) => x.id === complaintId);
    return c && canViewComplaint(this.user(viewerId), c) ? c : null;
  }

  async findSimilar(viewerId: string, category: CategoryId, location: string) {
    this.user(viewerId);
    return findSimilar(this.data.complaints, category, location).filter(
      (c) => c.createdBy !== viewerId && !c.joinedByIds.includes(viewerId),
    );
  }

  async locationSuggestions() {
    return locationSuggestions(this.data.complaints);
  }

  createComplaint(actorId: string, input: E.NewComplaintInput) {
    return this.withKept(input.attachments, (attachments) =>
      this.mutate((d) => E.createComplaint(d, this.ctx, actorId, { ...input, attachments })),
    );
  }

  joinComplaint(actorId: string, complaintId: string) {
    return this.mutate((d) => E.joinComplaint(d, this.ctx, actorId, complaintId));
  }

  async addPeople(actorId: string, complaintId: string, userIds: string[]) {
    const added = await this.mutate((d) => E.addPeople(d, this.ctx, actorId, complaintId, userIds));
    return added.length;
  }

  async removePerson(actorId: string, complaintId: string, userId: string) {
    await this.mutate((d) => E.removePerson(d, this.ctx, actorId, complaintId, userId));
  }

  setSeverity(actorId: string, complaintId: string, severity: Severity) {
    return this.mutate((d) => E.setSeverity(d, this.ctx, actorId, complaintId, severity));
  }

  changeStatus(actorId: string, complaintId: string, to: Status) {
    return this.mutate((d) => E.changeStatus(d, this.ctx, actorId, complaintId, to));
  }

  reopenComplaint(actorId: string, complaintId: string, reason: string) {
    return this.mutate((d) => E.reopenComplaint(d, this.ctx, actorId, complaintId, reason));
  }

  async resolveComplaint(actorId: string, complaintId: string) {
    const uris = await this.mutate((d) => {
      const files = E.chatAttachmentUris(d, complaintId);
      E.resolveComplaint(d, this.ctx, actorId, complaintId);
      return files;
    });
    // The chat is gone from the data, so its photos and videos go too.
    await this.media.remove(uris);
  }

  // ---------- Chat ----------

  async listMessages(viewerId: string, complaintId: string) {
    const c = await this.getComplaint(viewerId, complaintId);
    if (!c) return [];
    return this.data.messages
      .filter((m) => m.complaintId === complaintId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  sendMessage(actorId: string, complaintId: string, text: string, attachments?: AttachmentDraft[]) {
    return this.withKept(attachments, (kept) =>
      this.mutate((d) => E.sendMessage(d, this.ctx, actorId, complaintId, text, kept)),
    );
  }

  // ---------- Notifications ----------

  async listNotifications(userId: string) {
    return this.data.notifications
      .filter((n) => n.toUserId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  markRead(userId: string, notificationId: string) {
    return this.mutate((d) => E.markRead(d, this.ctx, userId, notificationId));
  }

  markAllRead(userId: string) {
    return this.mutate((d) => E.markAllRead(d, this.ctx, userId));
  }

  async countRecipients(actorId: string, input: E.BroadcastInput) {
    return E.broadcastRecipients(this.data, actorId, input).length;
  }

  sendBroadcast(actorId: string, input: E.BroadcastInput) {
    return this.mutate((d) => E.sendBroadcast(d, this.ctx, actorId, input));
  }

  async listBroadcasts(actorId: string) {
    if (this.user(actorId).role !== 'admin') return [];
    return [...this.data.broadcasts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async broadcastReaders(actorId: string, broadcastId: string) {
    if (this.user(actorId).role !== 'admin') return [];
    return this.data.notifications.filter((n) => n.broadcastId === broadcastId && n.readAt).map((n) => n.toUserId);
  }

  async resetDemoData() {
    await this.mutate((d) => {
      Object.assign(d, buildSeed());
    });
    await this.media.clear();
    await this.store.removeItem(SESSION_KEY);
  }
}
