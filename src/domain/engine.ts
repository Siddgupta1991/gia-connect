/**
 * Pure business rules that change the Stage 1 database.
 * Every function mutates the `db` it receives; the repository passes in a copy and saves it.
 * All permission checks live here so that screens cannot bypass them.
 */
import { getActiveActor } from './accounts';
import { getCategory } from './categories';
import { DomainError } from './errors';
import { displayName, normaliseLocation, SEVERITY_LABEL, shortName, STATUS_LABEL } from './labels';
import { transitionKind } from './lifecycle';
import * as N from './notifications';
import type {
  Attachment,
  AttachmentDraft,
  Audience,
  Broadcast,
  CategoryId,
  Complaint,
  Database,
  GeoPoint,
  Message,
  Severity,
  Status,
  User,
} from './types';
import {
  LIMITS,
  validateAttachments,
  validateDescription,
  validateGeo,
  validateLocation,
} from './validation';
import { canAddPeople, canChat, canViewComplaint, isInThread, unique } from './visibility';

export { DomainError };

export interface Ctx {
  now: () => string;
  id: () => string;
}

function getUser(db: Database, id: string): User {
  const u = db.users.find((x) => x.id === id);
  if (!u) throw new DomainError('User not found');
  return u;
}

function getComplaintFor(db: Database, actor: User, complaintId: string): Complaint {
  const c = db.complaints.find((x) => x.id === complaintId);
  // Same error for "missing" and "not allowed" so hidden complaints do not leak.
  if (!c || !canViewComplaint(actor, c)) throw new DomainError('Complaint not found');
  return c;
}

function notify(db: Database, ctx: Ctx, drafts: N.NotificationDraft[]) {
  db.notifications.push(...N.materialise(drafts, ctx.now(), ctx.id));
}

function systemMessage(db: Database, ctx: Ctx, complaintId: string, text: string) {
  db.messages.push({ id: ctx.id(), complaintId, senderId: null, kind: 'system', text, createdAt: ctx.now() });
}

/** Admins who act on a complaint join its thread so they receive its updates. */
function joinAsWorker(actor: User, c: Complaint) {
  if (actor.role === 'admin' && !c.participantIds.includes(actor.id)) c.participantIds.push(actor.id);
}

function actorLabel(actor: User): string {
  return actor.role === 'admin' ? 'Admin' : shortName(actor);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ---------- Complaints ----------

export interface NewComplaintInput {
  category: CategoryId;
  subCategory: string;
  location: string;
  description: string;
  attachments?: AttachmentDraft[];
  geo?: GeoPoint | null;
}

export function validateAttachmentsOrThrow(drafts: AttachmentDraft[]) {
  const err = validateAttachments(drafts);
  if (err) throw new DomainError(err, 'attachments');
}

function toAttachments(ctx: Ctx, drafts: AttachmentDraft[] = []): Attachment[] {
  validateAttachmentsOrThrow(drafts);
  return drafts.map((d) => ({
    id: ctx.id(),
    kind: d.kind,
    uri: d.uri,
    width: d.width,
    height: d.height,
    durationMs: d.kind === 'image' ? null : d.durationMs,
  }));
}

/** File uris of every attachment in a complaint's chat. Used to delete the files on resolution. */
export function chatAttachmentUris(db: Database, complaintId: string): string[] {
  return db.messages.filter((m) => m.complaintId === complaintId).flatMap((m) => (m.attachments ?? []).map((a) => a.uri));
}

/** Every attachment file the data refers to. */
export function allAttachmentUris(db: Database): string[] {
  return [
    ...db.complaints.flatMap((c) => (c.attachments ?? []).map((a) => a.uri)),
    ...db.messages.flatMap((m) => (m.attachments ?? []).map((a) => a.uri)),
  ];
}

export function createComplaint(db: Database, ctx: Ctx, actorId: string, input: NewComplaintInput): Complaint {
  const actor = getActiveActor(db, actorId);
  const cat = getCategory(input.category);
  if (!cat.subCategories.includes(input.subCategory)) throw new DomainError('Pick a sub category', 'subCategory');
  const locErr = validateLocation(input.location);
  if (locErr) throw new DomainError(locErr, 'location');
  const descErr = validateDescription(input.description);
  if (descErr) throw new DomainError(descErr, 'description');
  const attachments = toAttachments(ctx, input.attachments);
  const geoErr = validateGeo(input.geo);
  if (geoErr) throw new DomainError(geoErr, 'geo');
  const geo: GeoPoint | null = input.geo
    ? {
        lat: Math.round(input.geo.lat * 1e6) / 1e6,
        lng: Math.round(input.geo.lng * 1e6) / 1e6,
        accuracyM: input.geo.accuracyM === null ? null : Math.round(input.geo.accuracyM),
      }
    : null;

  const now = ctx.now();
  const c: Complaint = {
    id: ctx.id(),
    number: db.nextComplaintNumber++,
    category: input.category,
    subCategory: input.subCategory,
    location: input.location.trim().replace(/\s+/g, ' '),
    locationKey: normaliseLocation(input.location),
    description: input.description.trim(),
    severity: null,
    status: 'open',
    createdBy: actor.id,
    participantIds: [actor.id],
    joinedByIds: [],
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    resolvedBy: null,
    chatDeleted: false,
    attachments,
    geo,
  };
  db.complaints.push(c);
  systemMessage(db, ctx, c.id, `${displayName(actor)} raised this complaint`);
  notify(db, ctx, [N.complaintRaised(db.users, actor, c)]);
  return c;
}

/** "Me too". Any member may join an active complaint found by the duplicate check. */
export function joinComplaint(db: Database, ctx: Ctx, actorId: string, complaintId: string): Complaint {
  const actor = getActiveActor(db, actorId);
  const c = db.complaints.find((x) => x.id === complaintId);
  if (!c) throw new DomainError('Complaint not found');
  if (c.status === 'resolved') throw new DomainError('This complaint is already resolved');
  if (isInThread(actor.id, c)) return c;
  c.joinedByIds.push(actor.id);
  c.updatedAt = ctx.now();
  systemMessage(db, ctx, c.id, `${displayName(actor)} also reported this`);
  notify(db, ctx, [N.complaintJoined(db.users, actor, c)]);
  return c;
}

export function addPeople(db: Database, ctx: Ctx, actorId: string, complaintId: string, userIds: string[]): string[] {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  if (!canAddPeople(actor, c)) throw new DomainError('You cannot add people to this complaint');
  const added = unique(userIds).filter((id) => db.users.some((u) => u.id === id && u.status === 'approved') && !isInThread(id, c));
  if (added.length === 0) throw new DomainError('Pick at least one new person');
  joinAsWorker(actor, c);
  c.participantIds.push(...added);
  c.updatedAt = ctx.now();
  const names = added.map((id) => shortName(getUser(db, id)));
  systemMessage(db, ctx, c.id, `${actorLabel(actor)} added ${joinNames(names)} to this complaint`);
  notify(db, ctx, [N.peopleAdded(actor, c, added)]);
  return added;
}

/** The admin takes someone out of a complaint. The person who raised it always stays. */
export function removePerson(db: Database, ctx: Ctx, actorId: string, complaintId: string, userId: string) {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  if (actor.role !== 'admin') throw new DomainError('Only the admin can remove people');
  if (c.status === 'resolved') throw new DomainError('This complaint is already resolved');
  if (userId === c.createdBy) throw new DomainError('The person who raised the complaint cannot be removed');
  if (userId === actor.id) throw new DomainError('You cannot remove yourself');
  if (!c.participantIds.includes(userId) && !c.joinedByIds.includes(userId)) throw new DomainError('This person is not in the complaint');
  const person = getUser(db, userId);
  c.participantIds = c.participantIds.filter((id) => id !== userId);
  c.joinedByIds = c.joinedByIds.filter((id) => id !== userId);
  c.updatedAt = ctx.now();
  systemMessage(db, ctx, c.id, `${actorLabel(actor)} removed ${shortName(person)} from this complaint`);
  notify(db, ctx, [N.personRemoved(actor, c, userId)]);
}

export function setSeverity(db: Database, ctx: Ctx, actorId: string, complaintId: string, severity: Severity) {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  if (actor.role !== 'admin') throw new DomainError('Only the admin can set severity');
  if (c.status === 'resolved') throw new DomainError('This complaint is already resolved');
  if (c.severity === severity) return;
  joinAsWorker(actor, c);
  c.severity = severity;
  c.updatedAt = ctx.now();
  systemMessage(db, ctx, c.id, `Severity set to ${SEVERITY_LABEL[severity]}`);
  notify(db, ctx, [N.severitySet(actor, c, SEVERITY_LABEL[severity])]);
}

/** Work moves: Open to In progress, In progress to Fixed. */
export function changeStatus(db: Database, ctx: Ctx, actorId: string, complaintId: string, to: Status) {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  const kind = transitionKind(actor, c, to);
  if (kind === 'confirm' || kind === 'force_resolve') return resolveComplaint(db, ctx, actorId, complaintId);
  if (kind === 'reopen') throw new DomainError('Give a reason to reopen');
  if (kind === null) throw new DomainError(`You cannot move this complaint to ${STATUS_LABEL[to]}`);
  joinAsWorker(actor, c);
  c.status = to;
  c.updatedAt = ctx.now();
  systemMessage(db, ctx, c.id, `Status changed to ${STATUS_LABEL[to]} by ${actorLabel(actor)}`);
  notify(db, ctx, N.statusChanged(actor, c, to));
}

export function reopenComplaint(db: Database, ctx: Ctx, actorId: string, complaintId: string, reason: string) {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  if (transitionKind(actor, c, 'in_progress') !== 'reopen') throw new DomainError('This complaint cannot be reopened');
  const why = reason.trim();
  if (why.length < LIMITS.reasonMin) throw new DomainError('Tell us why it is not fixed', 'reason');
  c.status = 'in_progress';
  c.updatedAt = ctx.now();
  systemMessage(db, ctx, c.id, `Reopened by ${actorLabel(actor)}. Reason: ${why}`);
  notify(db, ctx, [N.reopened(db.users, actor, c, why)]);
}

/**
 * Complainant confirms a fix, or an admin force resolves.
 * The entire chat (text and system messages) is hard deleted. The complaint record stays.
 */
export function resolveComplaint(db: Database, ctx: Ctx, actorId: string, complaintId: string) {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  const kind = transitionKind(actor, c, 'resolved');
  if (kind !== 'confirm' && kind !== 'force_resolve') throw new DomainError('You cannot resolve this complaint');
  const now = ctx.now();
  c.status = 'resolved';
  c.updatedAt = now;
  c.resolvedAt = now;
  c.resolvedBy = actor.id;
  c.chatDeleted = true;
  db.messages = db.messages.filter((m) => m.complaintId !== c.id);
  notify(db, ctx, N.statusChanged(actor, c, 'resolved'));
}

export function sendMessage(
  db: Database,
  ctx: Ctx,
  actorId: string,
  complaintId: string,
  text: string,
  drafts: AttachmentDraft[] = [],
): Message {
  const actor = getActiveActor(db, actorId);
  const c = getComplaintFor(db, actor, complaintId);
  if (!canChat(actor, c)) throw new DomainError('This chat is closed');
  const body = text.trim();
  if (!body && drafts.length === 0) throw new DomainError('Type a message');
  if (body.length > LIMITS.messageMax) throw new DomainError('Message is too long');
  const attachments = toAttachments(ctx, drafts);
  joinAsWorker(actor, c);
  const m: Message = { id: ctx.id(), complaintId: c.id, senderId: actor.id, kind: 'text', text: body, createdAt: ctx.now() };
  if (attachments.length > 0) m.attachments = attachments;
  db.messages.push(m);
  c.updatedAt = m.createdAt;
  notify(db, ctx, [N.newMessage(actor, c, body || mediaSummary(attachments))]);
  return m;
}

/** "Sent a photo", "Sent 2 videos", "Sent 3 photos and videos". */
export function mediaSummary(list: { kind: string }[]): string {
  const photos = list.filter((a) => a.kind === 'image').length;
  const voices = list.filter((a) => a.kind === 'audio').length;
  const videos = list.length - photos - voices;
  if (voices === list.length) return voices === 1 ? 'Sent a voice note' : `Sent ${voices} voice notes`;
  if (voices) return `Sent ${list.length} attachments`;
  if (photos && videos) return `Sent ${list.length} photos and videos`;
  if (videos) return videos === 1 ? 'Sent a video' : `Sent ${videos} videos`;
  return photos === 1 ? 'Sent a photo' : `Sent ${photos} photos`;
}

// ---------- Notifications ----------

export interface BroadcastInput {
  title: string;
  body: string;
  audience: Audience;
  selectedIds?: string[];
  complaintId?: string | null;
}

export function broadcastRecipients(db: Database, actorId: string, input: BroadcastInput): string[] {
  return N.resolveAudience({
    users: db.users,
    complaints: db.complaints,
    audience: input.audience,
    senderId: actorId,
    selectedIds: input.selectedIds,
    complaintId: input.complaintId,
  });
}

export function sendBroadcast(db: Database, ctx: Ctx, actorId: string, input: BroadcastInput): Broadcast {
  const actor = getActiveActor(db, actorId);
  if (actor.role !== 'admin') throw new DomainError('Only the admin can send notifications');
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) throw new DomainError('Add a title', 'title');
  if (title.length > LIMITS.broadcastTitleMax) throw new DomainError('Title is too long', 'title');
  if (!body) throw new DomainError('Add a message', 'body');
  if (body.length > LIMITS.broadcastBodyMax) throw new DomainError('Message is too long', 'body');
  if (input.audience === 'complaint' && !db.complaints.some((c) => c.id === input.complaintId))
    throw new DomainError('Pick a complaint', 'audience');
  const recipientIds = broadcastRecipients(db, actorId, input);
  if (recipientIds.length === 0) throw new DomainError('Nobody will get this. Pick an audience.', 'audience');
  const b: Broadcast = {
    id: ctx.id(),
    sentBy: actor.id,
    title,
    body,
    audience: input.audience,
    recipientIds,
    complaintId: input.audience === 'complaint' ? (input.complaintId ?? null) : null,
    createdAt: ctx.now(),
  };
  db.broadcasts.push(b);
  notify(db, ctx, [
    { toUserIds: recipientIds, kind: 'custom', title, body, complaintId: b.complaintId, broadcastId: b.id },
  ]);
  return b;
}

export function markRead(db: Database, ctx: Ctx, userId: string, notificationId: string) {
  const n = db.notifications.find((x) => x.id === notificationId && x.toUserId === userId);
  if (n && !n.readAt) n.readAt = ctx.now();
}

export function markAllRead(db: Database, ctx: Ctx, userId: string) {
  const now = ctx.now();
  for (const n of db.notifications) if (n.toUserId === userId && !n.readAt) n.readAt = now;
}
