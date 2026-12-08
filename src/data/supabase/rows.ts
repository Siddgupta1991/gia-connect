/**
 * Database rows (snake_case) and conversion to and from the domain types.
 * Shared by the app (SupabaseRepository) and the `api` Edge Function, so both read the data the same way.
 */
import type { AppNotification, Attachment, Broadcast, Complaint, GeoPoint, Message, PublicUser, User } from '../../domain/types';

export interface ProfileRow {
  id: string;
  username: string;
  name: string;
  mobile: string;
  industry_name: string;
  plot_no: string;
  role: User['role'];
  created_at: string;
}

export interface ComplaintRow {
  id: string;
  number: number;
  category: Complaint['category'];
  sub_category: string;
  location: string;
  location_key: string;
  description: string;
  severity: Complaint['severity'];
  status: Complaint['status'];
  created_by: string;
  participant_ids: string[];
  joined_by_ids: string[];
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  chat_deleted: boolean;
  attachments: Attachment[];
  geo: GeoPoint | null;
}

export interface MessageRow {
  id: string;
  complaint_id: string;
  sender_id: string | null;
  kind: Message['kind'];
  text: string;
  attachments: Attachment[] | null;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  to_user_id: string;
  kind: AppNotification['kind'];
  title: string;
  body: string;
  complaint_id: string | null;
  broadcast_id: string | null;
  created_at: string;
  read_at: string | null;
}

export interface BroadcastRow {
  id: string;
  sent_by: string;
  title: string;
  body: string;
  audience: Broadcast['audience'];
  recipient_ids: string[];
  complaint_id: string | null;
  created_at: string;
}

/** Postgres returns "2026-12-08 10:00:00+00"; the app compares ISO strings, so normalise. */
const iso = (s: string): string => new Date(s).toISOString();
const isoOrNull = (s: string | null): string | null => (s ? iso(s) : null);

export const toUser = (r: ProfileRow): PublicUser => ({
  id: r.id,
  username: r.username,
  name: r.name,
  mobile: r.mobile,
  industryName: r.industry_name,
  plotNo: r.plot_no,
  role: r.role,
  createdAt: iso(r.created_at),
});

export const fromUser = (u: PublicUser): ProfileRow => ({
  id: u.id,
  username: u.username,
  name: u.name,
  mobile: u.mobile,
  industry_name: u.industryName,
  plot_no: u.plotNo,
  role: u.role,
  created_at: u.createdAt,
});

export const toComplaint = (r: ComplaintRow): Complaint => ({
  id: r.id,
  number: r.number,
  category: r.category,
  subCategory: r.sub_category,
  location: r.location,
  locationKey: r.location_key,
  description: r.description,
  severity: r.severity,
  status: r.status,
  createdBy: r.created_by,
  participantIds: r.participant_ids ?? [],
  joinedByIds: r.joined_by_ids ?? [],
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  resolvedAt: isoOrNull(r.resolved_at),
  resolvedBy: r.resolved_by,
  chatDeleted: r.chat_deleted,
  attachments: r.attachments ?? [],
  geo: r.geo ?? null,
});

export const fromComplaint = (c: Complaint): ComplaintRow => ({
  id: c.id,
  number: c.number,
  category: c.category,
  sub_category: c.subCategory,
  location: c.location,
  location_key: c.locationKey,
  description: c.description,
  severity: c.severity,
  status: c.status,
  created_by: c.createdBy,
  participant_ids: c.participantIds,
  joined_by_ids: c.joinedByIds,
  created_at: c.createdAt,
  updated_at: c.updatedAt,
  resolved_at: c.resolvedAt,
  resolved_by: c.resolvedBy,
  chat_deleted: c.chatDeleted,
  attachments: c.attachments ?? [],
  geo: c.geo ?? null,
});

export const toMessage = (r: MessageRow): Message => {
  const m: Message = {
    id: r.id,
    complaintId: r.complaint_id,
    senderId: r.sender_id,
    kind: r.kind,
    text: r.text,
    createdAt: iso(r.created_at),
  };
  if (r.attachments && r.attachments.length > 0) m.attachments = r.attachments;
  return m;
};

export const fromMessage = (m: Message): MessageRow => ({
  id: m.id,
  complaint_id: m.complaintId,
  sender_id: m.senderId,
  kind: m.kind,
  text: m.text,
  attachments: m.attachments ?? null,
  created_at: m.createdAt,
});

export const toNotification = (r: NotificationRow): AppNotification => ({
  id: r.id,
  toUserId: r.to_user_id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  complaintId: r.complaint_id,
  broadcastId: r.broadcast_id,
  createdAt: iso(r.created_at),
  readAt: isoOrNull(r.read_at),
});

export const fromNotification = (n: AppNotification): NotificationRow => ({
  id: n.id,
  to_user_id: n.toUserId,
  kind: n.kind,
  title: n.title,
  body: n.body,
  complaint_id: n.complaintId,
  broadcast_id: n.broadcastId,
  created_at: n.createdAt,
  read_at: n.readAt,
});

export const toBroadcast = (r: BroadcastRow): Broadcast => ({
  id: r.id,
  sentBy: r.sent_by,
  title: r.title,
  body: r.body,
  audience: r.audience,
  recipientIds: r.recipient_ids ?? [],
  complaintId: r.complaint_id,
  createdAt: iso(r.created_at),
});

export const fromBroadcast = (b: Broadcast): BroadcastRow => ({
  id: b.id,
  sent_by: b.sentBy,
  title: b.title,
  body: b.body,
  audience: b.audience,
  recipient_ids: b.recipientIds,
  complaint_id: b.complaintId,
  created_at: b.createdAt,
});

/** Usernames become a private sign-in email. No mail is ever sent to it. */
export const USERNAME_EMAIL_DOMAIN = 'users.gia-connect.app';
export const usernameToEmail = (username: string) => `${username.trim().toLowerCase()}@${USERNAME_EMAIL_DOMAIN}`;

/** The api function's request and response shapes. */
export type ApiAction =
  | 'register'
  | 'createComplaint'
  | 'joinComplaint'
  | 'addPeople'
  | 'setSeverity'
  | 'changeStatus'
  | 'reopenComplaint'
  | 'resolveComplaint'
  | 'sendMessage'
  | 'markRead'
  | 'markAllRead'
  | 'countRecipients'
  | 'sendBroadcast'
  | 'findSimilar'
  | 'locationSuggestions'
  | 'setRole'
  | 'savePushToken'
  | 'removePushToken'
  | 'seedDemo';
