/**
 * The server side of every write. Runs inside the `api` Edge Function.
 *
 * It loads only the rows an action needs, runs the same domain rules the app was tested with,
 * then writes back exactly what changed. Storage and auth are reached through the `Store` port,
 * so this file has no Supabase imports and is unit tested with an in-memory store.
 */
import * as A from '../../domain/accounts';
import { findSimilar, locationSuggestions } from '../../domain/duplicates';
import * as E from '../../domain/engine';
import type {
  AccountEvent,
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
import { normEmail, validatePassword, type RegisterInput } from '../../domain/validation';
import { canSeePerson, canViewComplaint, isStaff } from '../../domain/visibility';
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
  /** Profiles (public and private parts) to insert or update. */
  usersUpsert: PublicUser[];
  /** Contact details to remove (deleted accounts). */
  privateDelete: string[];
  accountEventsInsert: AccountEvent[];
}

/** A one-time link the phone uses to upload one file with an HTTP PUT. */
export interface UploadTicket {
  path: string;
  url: string;
  headers: Record<string, string>;
}

export interface Store {
  /** Every profile with its contact details (the server sees everything). */
  profiles(): Promise<PublicUser[]>;
  complaint(id: string): Promise<Complaint | null>;
  allComplaints(): Promise<Complaint[]>;
  messagesOf(complaintId: string): Promise<Message[]>;
  notification(id: string): Promise<AppNotification | null>;
  unreadNotifications(userId: string): Promise<AppNotification[]>;
  nextComplaintNumber(): Promise<number>;
  /** Sets the number the next new complaint gets. */
  setNextComplaintNumber(n: number): Promise<void>;
  commit(changes: Changes): Promise<void>;
  /** Which complaint each stored file belongs to. Paths without a link are left out. */
  mediaLinks(paths: string[]): Promise<MediaLink[]>;
  complaintsByIds(ids: string[]): Promise<Complaint[]>;
  /** File storage (Supabase Storage or Cloudflare R2). */
  signUploads(files: { path: string; mime: string }[]): Promise<UploadTicket[]>;
  signReads(paths: string[]): Promise<Record<string, string>>;
  /** Deletes stored files. Missing files are ignored. */
  removeMedia(paths: string[]): Promise<void>;
  // Supabase Auth
  createAuthUser(email: string, password: string): Promise<string>;
  updateAuthUser(id: string, changes: { email?: string; password?: string }): Promise<void>;
  deleteAuthUser(id: string): Promise<void>;
  /** True when the password is right for this person. */
  verifyPassword(userId: string, password: string): Promise<boolean>;
  /** Ends every signed in session of this person (phones must sign in again). */
  revokeSessions(userId: string): Promise<void>;
  /** One phone token belongs to whoever signed in on it last. */
  savePushToken(userId: string, token: string, platform: string): Promise<void>;
  removePushToken(token: string): Promise<void>;
  removePushTokensOf(userId: string): Promise<void>;
  /** Strong random numbers for temporary passwords. */
  random(): number;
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

export const emptyChanges = (): Changes => ({
  complaints: [],
  messagesInsert: [],
  messagesDelete: [],
  notificationsInsert: [],
  notificationsRead: [],
  broadcastsInsert: [],
  mediaInsert: [],
  usersUpsert: [],
  privateDelete: [],
  accountEventsInsert: [],
});

/** Server copies of users never carry passwords. Supabase Auth holds them. */
const withBlankPassword = (u: PublicUser): User => ({ ...u, password: '' });
const toPublic = ({ password: _p, ...u }: User): PublicUser => u;

const MEDIA_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime',
  'video/3gpp',
  'video/webm',
  'audio/mp4',
  'audio/webm',
  'audio/aac',
  'audio/mpeg',
]);
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
  'video/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/webm': 'weba',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
};
const MEDIA_URLS_MAX = 300;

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
  before: Map<string, string>; // complaint id -> JSON as loaded
  usersBefore: Map<string, string>; // user id -> JSON as loaded
  messageIds: Set<string>;
  notificationRead: Map<string, string | null>;
}

async function load(
  store: Store,
  opts: { complaintId?: string | null; messages?: boolean; notifications?: AppNotification[]; nextNumber?: boolean } = {},
): Promise<Loaded> {
  const [users, complaint, messages] = await Promise.all([
    store.profiles(),
    opts.complaintId ? store.complaint(opts.complaintId) : Promise.resolve(null),
    opts.complaintId && opts.messages ? store.messagesOf(opts.complaintId) : Promise.resolve([]),
  ]);
  const complaints = complaint ? [complaint] : [];
  const notifications = opts.notifications ?? [];
  const db: Database = {
    version: 2,
    users: users.map(withBlankPassword),
    complaints,
    messages,
    notifications,
    broadcasts: [],
    accountEvents: [],
    nextComplaintNumber: opts.nextNumber ? await store.nextComplaintNumber() : 0,
  };
  const copy = JSON.parse(JSON.stringify(db)) as Database;
  return {
    db: copy,
    before: new Map(complaints.map((c) => [c.id, JSON.stringify(c)])),
    usersBefore: new Map(copy.users.map((u) => [u.id, JSON.stringify(u)])),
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
  const changedUsers = db.users.filter((u) => l.usersBefore.get(u.id) !== JSON.stringify(u));
  ch.usersUpsert = changedUsers.filter((u) => u.status !== 'deleted' || l.usersBefore.has(u.id)).map(toPublic);
  ch.privateDelete = changedUsers.filter((u) => u.status === 'deleted').map((u) => u.id);
  ch.accountEventsInsert = db.accountEvents;
  return ch;
}

function mediaLinks(actorId: string, complaintId: string, messageId: string | null, list: { uri: string }[] = []): MediaLink[] {
  return list.map((a) => ({ path: a.uri, complaintId, messageId, ownerId: actorId }));
}

function asApiError(e: unknown): never {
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
const optStr = (p: Payload, k: string): string => (typeof p[k] === 'string' ? (p[k] as string) : '');

const randomName = (store: Store) =>
  `${Date.now().toString(36)}-${Math.floor(store.random() * 36 ** 8)
    .toString(36)
    .padStart(8, '0')}`;

/** Runs one action for the signed in user `actorId` (null only for register and seed). */
export async function runAction(
  store: Store,
  ctx: E.Ctx,
  action: ApiAction,
  actorId: string | null,
  p: Payload,
  opts: { seedSecretOk?: boolean } = {},
): Promise<Result> {
  try {
    return await dispatch(store, ctx, action, actorId, p, opts);
  } catch (e) {
    asApiError(e);
  }
}

async function dispatch(
  store: Store,
  ctx: E.Ctx,
  action: ApiAction,
  actorId: string | null,
  p: Payload,
  opts: { seedSecretOk?: boolean },
): Promise<Result> {
  if (action === 'register') return register(store, ctx, p as unknown as RegisterInput);
  if (action === 'seedDemo') {
    if (!opts.seedSecretOk) throw new ApiError('Not allowed', 403);
    return seedDemo(store);
  }
  if (!actorId) throw new ApiError('Please sign in again', 401);

  // ---------- Actions any signed in account may use (also while waiting for approval) ----------
  switch (action) {
    case 'uploadUrls':
      return uploadUrls(store, actorId, p);
    case 'mediaUrls':
      return mediaUrls(store, actorId, p);
    case 'updateProfile':
      return updateProfile(store, ctx, actorId, p);
    case 'changePassword':
      return changePassword(store, actorId, p);
    case 'deleteAccount':
      return deleteAccount(store, ctx, actorId, p);
    case 'markRead': {
      const n = await store.notification(str(p, 'notificationId'));
      if (!n || n.toUserId !== actorId) return { data: null, notifications: [] };
      const l = await load(store, { notifications: [n] });
      E.markRead(l.db, ctx, actorId, n.id);
      return commit(store, l, null);
    }
    case 'markAllRead': {
      const l = await load(store, { notifications: await store.unreadNotifications(actorId) });
      E.markAllRead(l.db, ctx, actorId);
      return commit(store, l, null);
    }
    case 'savePushToken': {
      const token = str(p, 'token');
      if (!/^(Expo|Exponent)PushToken\[[^\]]+\]$/.test(token)) throw new ApiError('Not a push token');
      await store.savePushToken(actorId, token, optStr(p, 'platform') || 'unknown');
      return { data: null, notifications: [] };
    }
    case 'removePushToken':
      await store.removePushToken(str(p, 'token'));
      return { data: null, notifications: [] };
    default:
      break;
  }

  // ---------- Everything else needs an approved account ----------
  const users = await store.profiles();
  const me = users.find((u) => u.id === actorId);
  if (!me) throw new ApiError('Please sign in again', 401);
  if (me.status !== 'approved') throw new ApiError(A.inactiveMessage(me), 403);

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

  const complaintId = typeof p.complaintId === 'string' ? p.complaintId : null;
  const userId = optStr(p, 'userId');
  let l: Loaded;
  let data: unknown = null;
  switch (action) {
    // ----- Complaints -----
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
      const m = E.sendMessage(l.db, ctx, actorId, str(p, 'complaintId'), optStr(p, 'text'), drafts);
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
    case 'removePerson':
      l = await load(store, { complaintId });
      E.removePerson(l.db, ctx, actorId, str(p, 'complaintId'), str(p, 'userId'));
      break;
    case 'setSeverity':
      l = await load(store, { complaintId });
      E.setSeverity(l.db, ctx, actorId, str(p, 'complaintId'), str(p, 'severity') as Severity);
      break;
    case 'reopenComplaint':
      l = await load(store, { complaintId });
      E.reopenComplaint(l.db, ctx, actorId, str(p, 'complaintId'), optStr(p, 'reason'));
      break;
    case 'countRecipients':
    case 'sendBroadcast': {
      const input = p.input as E.BroadcastInput;
      l = await load(store, { complaintId: input?.audience === 'complaint' ? (input.complaintId ?? null) : null });
      if (action === 'countRecipients') {
        if (me.role !== 'admin') throw new ApiError('Only the admin can send notifications', 403);
        return { data: E.broadcastRecipients(l.db, actorId, input).length, notifications: [] };
      }
      data = E.sendBroadcast(l.db, ctx, actorId, input);
      break;
    }

    // ----- Admin: accounts -----
    case 'approveMember':
      l = await load(store);
      A.approveMember(l.db, ctx, actorId, userId);
      break;
    case 'rejectMember':
      l = await load(store);
      A.rejectMember(l.db, ctx, actorId, userId, optStr(p, 'reason'));
      return commit(store, l, null, () => store.revokeSessions(userId));
    case 'suspendMember':
      l = await load(store);
      A.suspendMember(l.db, ctx, actorId, userId, optStr(p, 'reason'));
      return commit(store, l, null, () => store.revokeSessions(userId));
    case 'reactivateMember':
      l = await load(store);
      A.reactivateMember(l.db, ctx, actorId, userId);
      break;
    case 'setRole':
      l = await load(store);
      A.setRole(l.db, ctx, actorId, userId, str(p, 'role') as Role);
      break;
    case 'handOverAdmin':
      await requirePassword(store, me, optStr(p, 'password'));
      l = await load(store);
      A.handOverAdmin(l.db, ctx, actorId, userId);
      break;
    case 'stepDown':
      await requirePassword(store, me, optStr(p, 'password'));
      l = await load(store);
      A.stepDown(l.db, ctx, actorId);
      break;
    case 'resetMemberPassword': {
      l = await load(store);
      const target = A.adminResetPassword(l.db, ctx, actorId, userId);
      const temp = A.makeTempPassword(() => store.random());
      await store.updateAuthUser(target.id, { password: temp });
      return commit(store, l, temp, () => store.revokeSessions(target.id));
    }
    case 'createStaff': {
      l = await load(store);
      const created = A.createStaffAccount(l.db, ctx, actorId, (p.input ?? {}) as A.StaffInput);
      const temp = A.makeTempPassword(() => store.random());
      return createAuthAndCommit(store, l, created, temp, (u) => ({ user: toPublic(u), password: temp }));
    }
    case 'decideProfileChange':
      l = await load(store);
      A.decideProfileChange(l.db, ctx, actorId, userId, p.approve === true);
      break;
    default:
      throw new ApiError('Unknown action', 404);
  }
  return commit(store, l, data);
}

async function commit(store: Store, l: Loaded, data: unknown, after?: () => Promise<void>): Promise<Result> {
  const ch = diff(l);
  await store.commit(ch);
  if (after) await after();
  return { data, notifications: ch.notificationsInsert };
}

async function requirePassword(store: Store, me: PublicUser, password: string) {
  if (!password || !(await store.verifyPassword(me.id, password)))
    throw new ApiError('Your password is wrong', 400, 'password');
}

// ---------- Sign-up ----------

/**
 * Creates the account (waiting for approval) without its photo: the phone uploads the photo right
 * after signing in, then saves it with updateProfile. The admin cannot approve until a photo exists.
 */
async function register(store: Store, ctx: E.Ctx, input: RegisterInput): Promise<Result> {
  const l = await load(store);
  const u = A.register(l.db, ctx, { ...input, photoUri: 'pending-upload', consent: input.consent === true });
  u.photoUri = null;
  return createAuthAndCommit(store, l, u, input.password, toPublic);
}

/** Creates the sign-in for a new account, then saves it under the auth id. Undoes the sign-in if saving fails. */
async function createAuthAndCommit(store: Store, l: Loaded, u: User, password: string, result: (u: User) => unknown): Promise<Result> {
  let id: string;
  try {
    id = await store.createAuthUser(u.email, password);
  } catch {
    throw new ApiError('An account with this email already exists', 400, 'email');
  }
  // Use the auth id everywhere the new person appears.
  const tempId = u.id;
  const swap = (x: string) => (x === tempId ? id : x);
  u.id = id;
  for (const e of l.db.accountEvents) {
    e.userId = swap(e.userId);
    e.actorId = e.actorId ? swap(e.actorId) : null;
  }
  for (const n of l.db.notifications) n.toUserId = swap(n.toUserId);
  const ch = diff(l);
  try {
    await store.commit(ch);
  } catch (e) {
    await store.deleteAuthUser(id); // keep auth and profiles in step
    throw e;
  }
  return { data: result(u), notifications: ch.notificationsInsert };
}

// ---------- Own account ----------

async function updateProfile(store: Store, ctx: E.Ctx, actorId: string, p: Payload): Promise<Result> {
  const changes = (p.changes ?? {}) as A.ProfileChanges;
  if (changes.photoUri !== undefined && changes.photoUri !== null) {
    if (typeof changes.photoUri !== 'string' || !changes.photoUri.startsWith(`avatars/${actorId}/`) || changes.photoUri.includes('..'))
      throw new ApiError('The photo could not be found. Please take it again.', 400, 'photoUri');
  }
  const l = await load(store);
  const before = l.db.users.find((u) => u.id === actorId);
  const oldPhoto = before?.photoUri ?? null;
  const oldEmail = before?.email ?? '';
  const { user, waiting } = A.updateProfile(l.db, ctx, actorId, changes);
  if (normEmail(user.email) !== normEmail(oldEmail)) {
    try {
      await store.updateAuthUser(actorId, { email: user.email });
    } catch {
      throw new ApiError('An account with this email already exists', 400, 'email');
    }
  }
  const result = await commit(store, l, { user: toPublic(user), waiting });
  if (oldPhoto && oldPhoto !== user.photoUri) await store.removeMedia([oldPhoto]);
  return result;
}

async function changePassword(store: Store, actorId: string, p: Payload): Promise<Result> {
  const users = await store.profiles();
  const me = users.find((u) => u.id === actorId);
  if (!me || me.status === 'deleted') throw new ApiError('Please sign in again', 401);
  const next = optStr(p, 'newPassword');
  const err = validatePassword(next);
  if (err) throw new ApiError(err, 400, 'newPassword');
  if (!(await store.verifyPassword(me.id, optStr(p, 'currentPassword'))))
    throw new ApiError('Current password is wrong', 400, 'currentPassword');
  if (next === optStr(p, 'currentPassword')) throw new ApiError('Choose a different password', 400, 'newPassword');
  await store.updateAuthUser(actorId, { password: next });
  if (me.mustChangePassword) await store.commit({ ...emptyChanges(), usersUpsert: [{ ...me, mustChangePassword: false }] });
  // Every phone, this one included, must sign in again; the app does that here with the new password.
  await store.revokeSessions(actorId);
  return { data: null, notifications: [] };
}

async function deleteAccount(store: Store, ctx: E.Ctx, actorId: string, p: Payload): Promise<Result> {
  const users = await store.profiles();
  const me = users.find((u) => u.id === actorId);
  if (!me || me.status === 'deleted') throw new ApiError('This account is already closed');
  await requirePassword(store, me, optStr(p, 'password'));
  const l = await load(store);
  const { photoUri } = A.deleteAccount(l.db, ctx, actorId);
  await commit(store, l, null);
  await store.removePushTokensOf(actorId);
  if (photoUri) await store.removeMedia([photoUri]);
  await store.deleteAuthUser(actorId);
  return { data: null, notifications: [] };
}

// ---------- Files ----------

/** One-time upload links: profile photos to avatars/<me>/, complaint and chat media to uploads/<me>/. */
async function uploadUrls(store: Store, actorId: string, p: Payload): Promise<Result> {
  const files = Array.isArray(p.files) ? (p.files as { kind?: string; mime?: string }[]) : [];
  if (files.length === 0 || files.length > 3) throw new ApiError('Add up to 3 photos, videos or voice notes');
  const users = await store.profiles();
  const me = users.find((u) => u.id === actorId);
  if (!me || me.status === 'deleted' || me.status === 'rejected') throw new ApiError('This account is closed', 403);
  const wanted = files.map((f) => {
    const mime = String(f.mime ?? '');
    if (f.kind === 'avatar') {
      if (mime !== 'image/jpeg') throw new ApiError('Profile photos must be JPEG');
      return { path: `avatars/${actorId}/${randomName(store)}.jpg`, mime };
    }
    if (me.status !== 'approved') throw new ApiError(A.inactiveMessage(me), 403);
    if (!MEDIA_MIME.has(mime)) throw new ApiError('Only photos, videos and voice notes can be added');
    return { path: `uploads/${actorId}/${randomName(store)}.${EXT[mime]}`, mime };
  });
  return { data: await store.signUploads(wanted), notifications: [] };
}

/** Viewing links, only for files this person may see. Others are left out of the answer. */
async function mediaUrls(store: Store, actorId: string, p: Payload): Promise<Result> {
  const paths = [...new Set((Array.isArray(p.paths) ? p.paths : []).filter((x): x is string => typeof x === 'string'))];
  if (paths.length > MEDIA_URLS_MAX) throw new ApiError('Too many files at once');
  const users = await store.profiles();
  const me = users.find((u) => u.id === actorId);
  if (!me || me.status === 'deleted') return { data: {}, notifications: [] };

  const allowed: string[] = [];
  const others: string[] = [];
  for (const path of paths) {
    if (path.includes('..')) continue;
    const [top, owner] = path.split('/');
    if ((top === 'uploads' || top === 'avatars') && owner === actorId) allowed.push(path);
    else if (top === 'avatars') {
      const person = users.find((u) => u.photoUri === path);
      if (person && (canSeePerson(me, person) || isStaff(me))) allowed.push(path);
    } else if (top === 'uploads') others.push(path);
  }
  if (others.length > 0 && me.status === 'approved') {
    const links = await store.mediaLinks(others);
    const complaints = await store.complaintsByIds([...new Set(links.map((x) => x.complaintId))]);
    for (const link of links) {
      const c = complaints.find((x) => x.id === link.complaintId);
      if (c && canViewComplaint(me, c)) allowed.push(link.path);
    }
  }
  return { data: allowed.length ? await store.signReads(allowed) : {}, notifications: [] };
}

// ---------- Demo data ----------

/**
 * Loads the demo data into an empty project, with real accounts.
 * Refuses when any profile exists, so it can never overwrite real data.
 */
async function seedDemo(store: Store): Promise<Result> {
  if ((await store.profiles()).length > 0) throw new ApiError('The project already has users', 409);
  const seed = buildSeed();
  const ids = new Map<string, string>();
  const created: string[] = [];
  try {
    for (const u of SEED_USERS) {
      const id = await store.createAuthUser(u.email, u.password);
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
  ch.usersUpsert = seed.users.map((u) => toPublic({ ...u, id: map(u.id)! }));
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
  return { data: { users: ch.usersUpsert.length, complaints: ch.complaints.length, nextNumber: seed.nextComplaintNumber }, notifications: [] };
}
