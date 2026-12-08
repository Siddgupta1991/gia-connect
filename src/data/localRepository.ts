import { findSimilar, locationSuggestions } from '../domain/duplicates';
import * as E from '../domain/engine';
import type { AttachmentDraft, CategoryId, Complaint, Database, PublicUser, Role, Severity, Status, User } from '../domain/types';
import { LIMITS, type RegisterInput } from '../domain/validation';
import { canViewComplaint, visibleComplaints } from '../domain/visibility';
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

  // ---------- Auth and people ----------

  async login(username: string, password: string) {
    const u = toPublic(E.login(this.data, username, password));
    await this.store.setItem(SESSION_KEY, u.id);
    return u;
  }

  async register(input: RegisterInput) {
    const u = toPublic(await this.mutate((d) => E.register(d, this.ctx, input)));
    await this.store.setItem(SESSION_KEY, u.id);
    return u;
  }

  async currentUser() {
    const id = await this.store.getItem(SESSION_KEY);
    return id ? this.getUser(id) : null;
  }

  async logout() {
    await this.store.removeItem(SESSION_KEY);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (newPassword.length < LIMITS.passwordMin)
      throw new E.DomainError(`Use at least ${LIMITS.passwordMin} characters`, 'newPassword');
    await this.mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u || u.password !== currentPassword) throw new E.DomainError('Current password is wrong', 'currentPassword');
      u.password = newPassword;
    });
  }

  async setRole(actorId: string, userId: string, role: Exclude<Role, 'admin'>) {
    await this.mutate((d) => {
      if (d.users.find((x) => x.id === actorId)?.role !== 'admin') throw new E.DomainError('Only the admin can change roles');
      if (actorId === userId) throw new E.DomainError('You cannot change your own role');
      const u = d.users.find((x) => x.id === userId);
      if (!u) throw new E.DomainError('Person not found');
      u.role = role;
    });
  }

  async savePushToken() {
    // Stage 1 has no server to send pushes.
  }

  async removePushToken() {}

  async getUser(id: string) {
    const u = this.data.users.find((x) => x.id === id);
    return u ? toPublic(u) : null;
  }

  async listUsers() {
    return this.data.users.map(toPublic).sort((a, b) => a.name.localeCompare(b.name));
  }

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
