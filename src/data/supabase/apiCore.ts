/**
 * The server side of every write. Runs inside the `api` Edge Function.
 *
 * It loads only the rows an action needs, runs the same domain engine the app was tested with,
 * then writes back exactly what changed. Storage and auth are reached through the `Store` port,
 * so this file has no Supabase imports and is unit tested with an in-memory store.
 */
import { findSimilar, locationSuggestions } from '../../domain/duplicates';
import * as E from '../../domain/engine';
import type {
  AppNotification,
  AttachmentDraft,
  Broadcast,
  CategoryId,
  Complaint,
  Database,
  Message,
  PublicUser,
  Role,
  Severity,
  Status,
  User,
} from '../../domain/types';
import type { RegisterInput } from '../../domain/validation';
import { buildSeed, SEED_USERS } from '../seed';
import type { ApiAction } from './rows';

export interface MediaLink {
  path: string;
  complaintId: string;
  messageId: string | null;
  ownerId: string;
}

export interface Changes {
  complaints: Complaint[]; // upsert
  messagesInsert: Message[];
  messagesDelete: string[];
  notificationsInsert: AppNotification[];
  notificationsRead: { id: string; readAt: string }[];
  broadcastsInsert: Broadcast[];
  mediaInsert: MediaLink[];
  usersInsert: PublicUser[];
}

export interface Store {
  profiles(): Promise<PublicUser[]>;
  complaint(id: string): Promise<Complaint | null>;
  allComplaints(): Promise<Complaint[]>;
  messagesOf(complaintId: string): Promise<Message[]>;
  notification(id: string): Promise<AppNotification | null>;
  unreadNotifications(userId: string): Promise<AppNotification[]>;
  nextComplaintNumber(): Promise<number>;
  commit(changes: Changes): Promise<void>;
  /** Deletes files from the media bucket. Missing files are ignored. */
  removeMedia(paths: string[]): Promise<void>;
  createAuthUser(username: string, password: string): Promise<string>;
  deleteAuthUser(id: string): Promise<void>;
  setRole(userId: string, role: Role): Promise<void>;
  /** Sets the number the next new complaint gets. */
  setNextComplaintNumber(n: number): Promise<void>;
  /** One phone token belongs to whoever signed in on it last. */
  savePushToken(userId: string, token: string, platform: string): Promise<void>;
  removePushToken(token: string): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 400,
    public field?: string,
  ) {
    super(message);
  }
}

const emptyChanges = (): Changes => ({
  complaints: [],
  messagesInsert: [],
  messagesDelete: [],
  notificationsInsert: [],
  notificationsRead: [],
  broadcastsInsert: [],
  mediaInsert: [],
  usersInsert: [],
});

/** Server copies of users never carry passwords. Supabase Auth holds them. */
const withBlankPassword = (u: PublicUser): User => ({ ...u, password: '' });

/** Attachments must be files this person uploaded to their own folder. */
export function checkUploads(actorId: string, drafts: AttachmentDraft[] | undefined): AttachmentDraft[] {
  const list = drafts ?? [];
  E.validateAttachmentsOrThrow(list);
  const prefix = `uploads/${actorId}/`;
  for (const d of list) {
    if (typeof d.uri !== 'string' || !d.uri.startsWith(prefix) || d.uri.includes('..'))
      throw new ApiError('A photo or video could not be found. Please add it again.', 400, 'attachments');
  }
  return list;
}

interface Loaded {
  db: Database;
  before: Map<string, string>; // id -> JSON of loaded complaints
  messageIds: Set<string>;
  notificationRead: Map<string, string | null>;
}

async function load(
  store: Store,
  opts: { complaintId?: string | null; messages?: boolean; notifications?: AppNotification[]; nextNumber?: boolean },
): Promise<Loaded> {
  const [users, complaint, messages] = await Promise.all([
    store.profiles(),
    opts.complaintId ? store.complaint(opts.complaintId) : Promise.resolve(null),
    opts.complaintId && opts.messages ? store.messagesOf(opts.complaintId) : Promise.resolve([]),
  ]);
  const complaints = complaint ? [complaint] : [];
  const notifications = opts.notifications ?? [];
  const db: Database = {
    version: 1,
    users: users.map(withBlankPassword),
    complaints,
    messages,
    notifications,
    broadcasts: [],
    nextComplaintNumber: opts.nextNumber ? await store.nextComplaintNumber() : 0,
  };
  return {
    db: JSON.parse(JSON.stringify(db)) as Database,
    before: new Map(complaints.map((c) => [c.id, JSON.stringify(c)])),
    messageIds: new Set(messages.map((m) => m.id)),
    notificationRead: new Map(notifications.map((n) => [n.id, n.readAt])),
  };
}

function diff(l: Loaded): Changes {
  const ch = emptyChanges();
  const { db } = l;
  ch.complaints = db.complaints.filter((c) => l.before.get(c.id) !== JSON.stringify(c));
  ch.messagesInsert = db.messages.filter((m) => !l.messageIds.has(m.id));
  const kept = new Set(db.messages.map((m) => m.id));
  ch.messagesDelete = [...l.messageIds].filter((id) => !kept.has(id));
  for (const n of db.notifications) {
    if (!l.notificationRead.has(n.id)) ch.notificationsInsert.push(n);
    else if (n.readAt && l.notificationRead.get(n.id) !== n.readAt) ch.notificationsRead.push({ id: n.id, readAt: n.readAt });
  }
  ch.broadcastsInsert = db.broadcasts;
  return ch;
}

function mediaLinks(actorId: string, complaintId: string, messageId: string | null, list: { uri: string }[] = []): MediaLink[] {
  return list.map((a) => ({ path: a.uri, complaintId, messageId, ownerId: actorId }));
}

function asDomainError(e: unknown): never {
  if (e instanceof E.DomainError) throw new ApiError(e.message, 400, e.field);
  throw e;
}

export interface Result {
  data: unknown;
  /** Notifications created by this call, for push delivery. */
  notifications: AppNotification[];
}

type Payload = Record<string, unknown>;
const str = (p: Payload, k: string): string => {
  const v = p[k];
  if (typeof v !== 'string' || !v) throw new ApiError(`Missing ${k}`);
  return v;
};

/** Runs one action for the signed in user `actorId` (null only for register and seed). */
export async function runAction(
  store: Store,
  ctx: E.Ctx,
  action: ApiAction,
  actorId: string | null,
  p: Payload,
  opts: { seedSecretOk?: boolean } = {},
): Promise<Result> {
  if (action === 'register') return register(store, ctx, p as unknown as RegisterInput);
  if (action === 'seedDemo') {
    if (!opts.seedSecretOk) throw new ApiError('Not allowed', 403);
    return seedDemo(store);
  }
  if (!actorId) throw new ApiError('Please sign in again', 401);

  // Read-only helpers that need every complaint, not just the visible ones.
  if (action === 'findSimilar') {
    const all = await store.allComplaints();
    const list = findSimilar(all, str(p, 'category') as CategoryId, str(p, 'location'))
      .filter((c) => c.createdBy !== actorId && !c.joinedByIds.includes(actorId))
      .map((c) => ({ ...c, attachments: [], geo: null })); // not part of it yet, so no media or exact spot
    return { data: list, notifications: [] };
  }
  if (action === 'locationSuggestions') {
    return { data: locationSuggestions(await store.allComplaints()), notifications: [] };
  }
  if (action === 'savePushToken') {
    const token = str(p, 'token');
    if (!/^(Expo|Exponent)PushToken\[[^\]]+\]$/.test(token)) throw new ApiError('Not a push token');
    await store.savePushToken(actorId, token, typeof p.platform === 'string' ? p.platform : 'unknown');
    return { data: null, notifications: [] };
  }
  if (action === 'removePushToken') {
    await store.removePushToken(str(p, 'token'));
    return { data: null, notifications: [] };
  }
  if (action === 'setRole') return setRole(store, actorId, str(p, 'userId'), str(p, 'role') as Role);

  const complaintId = typeof p.complaintId === 'string' ? p.complaintId : null;
  let l: Loaded;
  let data: unknown = null;
  try {
    switch (action) {
      case 'createComplaint': {
        const input = p.input as E.NewComplaintInput;
        const attachments = checkUploads(actorId, input?.attachments);
        l = await load(store, { nextNumber: true });
        const c = E.createComplaint(l.db, ctx, actorId, { ...input, attachments });
        const ch = diff(l);
        ch.mediaInsert = mediaLinks(actorId, c.id, null, c.attachments);
        await store.commit(ch);
        return { data: c, notifications: ch.notificationsInsert };
      }
      case 'sendMessage': {
        const drafts = checkUploads(actorId, p.attachments as AttachmentDraft[] | undefined);
        l = await load(store, { complaintId });
        const m = E.sendMessage(l.db, ctx, actorId, str(p, 'complaintId'), typeof p.text === 'string' ? p.text : '', drafts);
        const ch = diff(l);
        ch.mediaInsert = mediaLinks(actorId, m.complaintId, m.id, m.attachments);
        await store.commit(ch);
        return { data: m, notifications: ch.notificationsInsert };
      }
      case 'resolveComplaint': {
        l = await load(store, { complaintId, messages: true });
        const files = E.chatAttachmentUris(l.db, str(p, 'complaintId'));
        E.resolveComplaint(l.db, ctx, actorId, str(p, 'complaintId'));
        const ch = diff(l);
        await store.commit(ch);
        await store.removeMedia(files); // the chat is gone, so are its photos and videos
        return { data: null, notifications: ch.notificationsInsert };
      }
      case 'changeStatus': {
        const to = str(p, 'to') as Status;
        l = await load(store, { complaintId, messages: to === 'resolved' });
        const files = to === 'resolved' ? E.chatAttachmentUris(l.db, str(p, 'complaintId')) : [];
        E.changeStatus(l.db, ctx, actorId, str(p, 'complaintId'), to);
        const ch = diff(l);
        await store.commit(ch);
        if (ch.messagesDelete.length > 0) await store.removeMedia(files);
        return { data: null, notifications: ch.notificationsInsert };
      }
      case 'joinComplaint':
        l = await load(store, { complaintId });
        data = E.joinComplaint(l.db, ctx, actorId, str(p, 'complaintId'));
        break;
      case 'addPeople':
        l = await load(store, { complaintId });
        data = E.addPeople(l.db, ctx, actorId, str(p, 'complaintId'), (p.userIds as string[]) ?? []).length;
        break;
      case 'setSeverity':
        l = await load(store, { complaintId });
        E.setSeverity(l.db, ctx, actorId, str(p, 'complaintId'), str(p, 'severity') as Severity);
        break;
      case 'reopenComplaint':
        l = await load(store, { complaintId });
        E.reopenComplaint(l.db, ctx, actorId, str(p, 'complaintId'), typeof p.reason === 'string' ? p.reason : '');
        break;
      case 'markRead': {
        const n = await store.notification(str(p, 'notificationId'));
        if (!n || n.toUserId !== actorId) return { data: null, notifications: [] };
        l = await load(store, { notifications: [n] });
        E.markRead(l.db, ctx, actorId, n.id);
        break;
      }
      case 'markAllRead':
        l = await load(store, { notifications: await store.unreadNotifications(actorId) });
        E.markAllRead(l.db, ctx, actorId);
        break;
      case 'countRecipients':
      case 'sendBroadcast': {
        const input = p.input as E.BroadcastInput;
        l = await load(store, { complaintId: input?.audience === 'complaint' ? (input.complaintId ?? null) : null });
        if (action === 'countRecipients') {
          const actor = l.db.users.find((u) => u.id === actorId);
          if (actor?.role !== 'admin') throw new ApiError('Only the admin can send notifications', 403);
          return { data: E.broadcastRecipients(l.db, actorId, input).length, notifications: [] };
        }
        data = E.sendBroadcast(l.db, ctx, actorId, input);
        break;
      }
      default:
        throw new ApiError('Unknown action', 404);
    }
  } catch (e) {
    asDomainError(e);
  }
  const ch = diff(l!);
  await store.commit(ch);
  return { data, notifications: ch.notificationsInsert };
}

async function register(store: Store, ctx: E.Ctx, input: RegisterInput): Promise<Result> {
  const users = await store.profiles();
  const db: Database = {
    version: 1,
    users: users.map(withBlankPassword),
    complaints: [],
    messages: [],
    notifications: [],
    broadcasts: [],
    nextComplaintNumber: 0,
  };
  let u: User;
  try {
    u = E.register(db, ctx, input);
  } catch (e) {
    asDomainError(e);
  }
  let id: string;
  try {
    id = await store.createAuthUser(u.username, input.password);
  } catch {
    throw new ApiError('This username is already taken', 400, 'username');
  }
  const { password: _password, ...pub } = { ...u, id };
  try {
    await store.commit({ ...emptyChanges(), usersInsert: [pub] });
  } catch (e) {
    await store.deleteAuthUser(id); // keep auth and profiles in step
    throw e;
  }
  return { data: pub, notifications: [] };
}

async function setRole(store: Store, actorId: string, userId: string, role: Role): Promise<Result> {
  const users = await store.profiles();
  const actor = users.find((u) => u.id === actorId);
  if (actor?.role !== 'admin') throw new ApiError('Only the admin can change roles', 403);
  if (userId === actorId) throw new ApiError('You cannot change your own role');
  if (role !== 'member' && role !== 'moderator') throw new ApiError('Pick member or moderator');
  if (!users.some((u) => u.id === userId)) throw new ApiError('Person not found', 404);
  await store.setRole(userId, role);
  return { data: null, notifications: [] };
}

/**
 * Loads the Stage 1 demo data into an empty project, with real accounts.
 * Refuses when any profile exists, so it can never overwrite real data.
 */
async function seedDemo(store: Store): Promise<Result> {
  if ((await store.profiles()).length > 0) throw new ApiError('The project already has users', 409);
  const seed = buildSeed();
  const ids = new Map<string, string>();
  const created: string[] = [];
  try {
    for (const u of SEED_USERS) {
      const id = await store.createAuthUser(u.username, u.password);
      created.push(id);
      ids.set(u.id, id);
    }
  } catch (e) {
    for (const id of created) await store.deleteAuthUser(id);
    throw e;
  }
  const uuid = () => crypto.randomUUID();
  for (const c of seed.complaints) ids.set(c.id, uuid());
  const map = (id: string | null) => (id ? (ids.get(id) ?? id) : null);

  const ch = emptyChanges();
  ch.usersInsert = seed.users.map(({ password: _p, ...u }) => ({ ...u, id: map(u.id)! }));
  ch.complaints = seed.complaints.map((c) => ({
    ...c,
    id: map(c.id)!,
    createdBy: map(c.createdBy)!,
    participantIds: c.participantIds.map((x) => map(x)!),
    joinedByIds: c.joinedByIds.map((x) => map(x)!),
    resolvedBy: map(c.resolvedBy),
  }));
  ch.messagesInsert = seed.messages.map((m) => ({ ...m, id: uuid(), complaintId: map(m.complaintId)!, senderId: map(m.senderId) }));
  ch.notificationsInsert = seed.notifications.map((n) => ({
    ...n,
    id: uuid(),
    toUserId: map(n.toUserId)!,
    complaintId: map(n.complaintId),
    broadcastId: null,
  }));
  await store.commit(ch);
  await store.setNextComplaintNumber(seed.nextComplaintNumber);
  return { data: { users: ch.usersInsert.length, complaints: ch.complaints.length, nextNumber: seed.nextComplaintNumber }, notifications: [] };
}
