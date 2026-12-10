export type Role = 'member' | 'moderator' | 'admin';

/** Where an account stands. Only "approved" accounts can use the app. */
export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'deleted';

export type Designation = 'owner' | 'manager' | 'staff';

export interface User {
  id: string;
  email: string;
  password: string; // only used by the offline demo; the online backend never stores it here
  name: string;
  /** Contact details. Empty when the viewer is not allowed to see them (online mode). */
  mobile: string;
  address: string;
  membershipNo: string;
  industryName: string; // company name
  designation: Designation;
  plotNo: string;
  /** Profile photo: a storage path online, a file uri offline. */
  photoUri: string | null;
  role: Role;
  status: AccountStatus;
  /** Set after the admin gives a temporary password; the person must choose a new one. */
  mustChangePassword: boolean;
  /** A company or membership number change waiting for the admin. */
  pendingIndustryName: string | null;
  pendingMembershipNo: string | null;
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
}

export type AccountEventKind =
  | 'registered'
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'reactivated'
  | 'role_changed'
  | 'admin_handover'
  | 'password_reset_by_admin'
  | 'profile_change_requested'
  | 'profile_change_approved'
  | 'profile_change_rejected'
  | 'deleted';

/** History of decisions about an account, shown to the admin. */
export interface AccountEvent {
  id: string;
  userId: string;
  kind: AccountEventKind;
  detail: string;
  actorId: string | null;
  createdAt: string;
}

export type CategoryId = 'road' | 'water' | 'dead_animal' | 'parking' | 'other';
export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type Status = 'open' | 'in_progress' | 'fixed' | 'resolved';

export type AttachmentKind = 'image' | 'video' | 'audio';

/** A photo or video. `uri` points at a file kept in the app's own storage on this phone. */
export interface Attachment {
  id: string;
  kind: AttachmentKind;
  uri: string;
  width: number;
  height: number;
  durationMs: number | null; // videos only
}

/** What the picker hands over before the attachment is saved. */
export type AttachmentDraft = Omit<Attachment, 'id'>;

/** A GPS point captured on the phone when raising a complaint. */
export interface GeoPoint {
  lat: number;
  lng: number;
  /** Radius of uncertainty in metres, when the phone reports it. */
  accuracyM: number | null;
}

export interface Complaint {
  id: string;
  number: number; // human friendly, shown as #101
  category: CategoryId;
  subCategory: string;
  location: string; // free text, normalised for matching
  locationKey: string; // lowercase, trimmed, collapsed spaces
  description: string;
  severity: Severity | null; // null until admin sets it
  status: Status;
  createdBy: string; // user id
  participantIds: string[]; // includes creator, plus added people. Admins always have access.
  joinedByIds: string[]; // members who joined as "me too"
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  chatDeleted: boolean;
  /** Photos and videos added when raising. Optional so data saved before this field still loads. */
  attachments?: Attachment[];
  /** Exact spot, when the member shared GPS. Optional: older complaints and members who skip it have none. */
  geo?: GeoPoint | null;
}

export interface Message {
  id: string;
  complaintId: string;
  senderId: string | null; // null for system messages
  kind: 'text' | 'system';
  text: string; // may be empty when the message carries attachments
  attachments?: Attachment[];
  createdAt: string;
}

export type NotificationKind =
  | 'complaint_raised'
  | 'added_to_complaint'
  | 'status_changed'
  | 'new_message'
  | 'account'
  | 'custom';

export interface AppNotification {
  id: string;
  toUserId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  complaintId: string | null;
  createdAt: string;
  readAt: string | null;
  broadcastId: string | null;
}

export type Audience = 'everyone' | 'members' | 'moderators' | 'selected' | 'complaint';

export interface Broadcast {
  id: string;
  sentBy: string;
  title: string;
  body: string;
  audience: Audience;
  recipientIds: string[];
  complaintId: string | null;
  createdAt: string;
}

/** The whole Stage 1 data set, as stored on the phone. */
export interface Database {
  version: number;
  users: User[];
  complaints: Complaint[];
  messages: Message[];
  notifications: AppNotification[];
  broadcasts: Broadcast[];
  accountEvents: AccountEvent[];
  nextComplaintNumber: number;
}

/** A user without the password, safe to hand to screens. */
export type PublicUser = Omit<User, 'password'>;
