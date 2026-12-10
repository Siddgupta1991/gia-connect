/**
 * Database rows (snake_case) and conversion to and from the domain types.
 * Shared by the app (SupabaseRepository) and the `api` Edge Function, so both read the data the same way.
 */
import type { AccountEvent, AppNotification, Attachment, Broadcast, Complaint, GeoPoint, Message, PublicUser, User } from '../../domain/types';

/** The part of a profile approved members can see. */
export interface ProfileRow {
  id: string;
  username: string | null; // legacy, unused
  name: string;
  industry_name: string;
  designation: User['designation'];
  plot_no: string;
  photo_path: string | null;
  role: User['role'];
  status: User['status'];
  must_change_password: boolean;
  pending_industry_name: string | null;
  pending_membership_no: string | null;
  created_at: string;
  approved_at: string | null;
  approved_by: string | null;
}

/** Contact details, readable only by the person, staff and people sharing a complaint. */
export interface PrivateRow {
  id: string;
  email: string;
  mobile: string;
  address: string;
  membership_no: string;
}

export interface AccountEventRow {
  id: string;
  user_id: string;
  kind: AccountEvent['kind'];
  detail: string;
  actor_id: string | null;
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

export const toUser = (r: ProfileRow, p?: PrivateRow | null): PublicUser => ({
  id: r.id,
  name: r.name,
  email: p?.email ?? '',
  mobile: p?.mobile ?? '',
  address: p?.address ?? '',
  membershipNo: p?.membership_no ?? '',
  industryName: r.industry_name,
  designation: r.designation,
  plotNo: r.plot_no,
  photoUri: r.photo_path,
  role: r.role,
  status: r.status,
  mustChangePassword: r.must_change_password,
  pendingIndustryName: r.pending_industry_name,
  pendingMembershipNo: r.pending_membership_no,
  createdAt: iso(r.created_at),
  approvedAt: isoOrNull(r.approved_at),
  approvedBy: r.approved_by,
});

export const fromUser = (u: PublicUser): ProfileRow => ({
  id: u.id,
  username: null,
  name: u.name,
  industry_name: u.industryName,
  designation: u.designation,
  plot_no: u.plotNo,
  photo_path: u.photoUri,
  role: u.role,
  status: u.status,
  must_change_password: u.mustChangePassword,
  pending_industry_name: u.pendingIndustryName,
  pending_membership_no: u.pendingMembershipNo,
  created_at: u.createdAt,
  approved_at: u.approvedAt,
  approved_by: u.approvedBy,
});

export const fromUserPrivate = (u: PublicUser): PrivateRow => ({
  id: u.id,
  email: u.email,
  mobile: u.mobile,
  address: u.address,
  membership_no: u.membershipNo,
});

export const toAccountEvent = (r: AccountEventRow): AccountEvent => ({
  id: r.id,
  userId: r.user_id,
  kind: r.kind,
  detail: r.detail,
  actorId: r.actor_id,
  createdAt: iso(r.created_at),
});

export const fromAccountEvent = (e: AccountEvent): AccountEventRow => ({
  id: e.id,
  user_id: e.userId,
  kind: e.kind,
  detail: e.detail,
  actor_id: e.actorId,
  created_at: e.createdAt,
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

/** The api function's request and response shapes. */
export type ApiAction =
  | 'register'
  | 'updateProfile'
  | 'changePassword'
  | 'deleteAccount'
  | 'approveMember'
  | 'rejectMember'
  | 'suspendMember'
  | 'reactivateMember'
  | 'handOverAdmin'
  | 'stepDown'
  | 'resetMemberPassword'
  | 'decideProfileChange'
  | 'uploadUrls'
  | 'mediaUrls'
  | 'createComplaint'
  | 'joinComplaint'
  | 'addPeople'
  | 'removePerson'
  | 'createStaff'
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
