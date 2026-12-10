import type { BroadcastInput, NewComplaintInput } from '../domain/engine';
import type { ProfileChanges, StaffInput } from '../domain/accounts';
import type {
  AccountEvent,
  AppNotification,
  AttachmentDraft,
  Broadcast,
  CategoryId,
  Complaint,
  Message,
  PublicUser,
  Role,
  Severity,
  Status,
} from '../domain/types';
import type { RegisterInput } from '../domain/validation';

/**
 * Every data operation used by the screens.
 * LocalRepository keeps everything on the phone (offline demo); SupabaseRepository is the shared backend.
 *
 * `actorId` / `viewerId` is the signed in user. A server implementation would take it from the
 * auth session instead and ignore the argument.
 */
export interface Repository {
  /** 'local' keeps everything on this phone (Stage 1). 'online' is the shared Supabase backend. */
  readonly mode: 'local' | 'online';
  init(): Promise<void>;
  /** Called after any change. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;

  // Sign in and the signed in person
  login(email: string, password: string): Promise<PublicUser>;
  /** Creates a pending account (with its photo) and signs in. The admin must approve it. */
  register(input: RegisterInput): Promise<PublicUser>;
  /** The person signed in on this phone, freshly read (their status may have changed). */
  currentUser(): Promise<PublicUser | null>;
  logout(): Promise<void>;
  /** Also signs this account out on every other phone. */
  changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void>;
  /** Emails a 6 digit code to reset a forgotten password. */
  requestPasswordReset(email: string): Promise<void>;
  /** Checks the code, sets the new password, signs out other phones and signs in here. */
  resetPassword(email: string, code: string, newPassword: string): Promise<PublicUser>;
  /** Saves profile changes. `waiting` is true when a company or membership change needs the admin. */
  updateProfile(userId: string, changes: ProfileChanges): Promise<{ user: PublicUser; waiting: boolean }>;
  /** Closes the person's own account after checking their password. */
  deleteAccount(userId: string, password: string): Promise<void>;

  // People. Contact details (mobile, email, address, membership number) are empty when the viewer may not see them.
  getUser(id: string): Promise<PublicUser | null>;
  listUsers(): Promise<PublicUser[]>;
  /** A link to show a stored photo (profile photo), or null. Cached. */
  photoUrl(path: string | null): Promise<string | null>;

  // Admin
  approveMember(actorId: string, userId: string): Promise<void>;
  rejectMember(actorId: string, userId: string, reason: string): Promise<void>;
  suspendMember(actorId: string, userId: string, reason: string): Promise<void>;
  reactivateMember(actorId: string, userId: string): Promise<void>;
  /** Member, moderator, or admin (adds a co-admin). */
  setRole(actorId: string, userId: string, role: Role): Promise<void>;
  /** The admin confirms with their password; the other person becomes admin and the actor a member. */
  handOverAdmin(actorId: string, userId: string, password: string): Promise<void>;
  /** Leaves the admin role while another admin remains. */
  stepDown(actorId: string, password: string): Promise<void>;
  /** Sets and returns a temporary password the member must change at next sign-in. */
  resetMemberPassword(actorId: string, userId: string): Promise<string>;
  /** Admin creates a sub-admin or admin. Returns the account and its one-time temporary password. */
  createStaff(actorId: string, input: StaffInput): Promise<{ user: PublicUser; password: string }>;
  decideProfileChange(actorId: string, userId: string, approve: boolean): Promise<void>;
  accountHistory(actorId: string, userId: string): Promise<AccountEvent[]>;

  /** Phone push notifications. No-ops where push is not available. */
  savePushToken(userId: string, token: string, platform: string): Promise<void>;
  removePushToken(token: string): Promise<void>;

  // Complaints (visibility rule applied here)
  listComplaints(viewerId: string): Promise<Complaint[]>;
  getComplaint(viewerId: string, complaintId: string): Promise<Complaint | null>;
  findSimilar(viewerId: string, category: CategoryId, location: string): Promise<Complaint[]>;
  locationSuggestions(): Promise<string[]>;
  createComplaint(actorId: string, input: NewComplaintInput): Promise<Complaint>;
  joinComplaint(actorId: string, complaintId: string): Promise<Complaint>;
  addPeople(actorId: string, complaintId: string, userIds: string[]): Promise<number>;
  removePerson(actorId: string, complaintId: string, userId: string): Promise<void>;
  setSeverity(actorId: string, complaintId: string, severity: Severity): Promise<void>;
  changeStatus(actorId: string, complaintId: string, to: Status): Promise<void>;
  reopenComplaint(actorId: string, complaintId: string, reason: string): Promise<void>;
  /** Resolves and permanently deletes the whole chat of the complaint. */
  resolveComplaint(actorId: string, complaintId: string): Promise<void>;

  // Chat
  listMessages(viewerId: string, complaintId: string): Promise<Message[]>;
  /** Text may be empty when photos or videos are attached. */
  sendMessage(actorId: string, complaintId: string, text: string, attachments?: AttachmentDraft[]): Promise<Message>;

  // Notifications
  listNotifications(userId: string): Promise<AppNotification[]>;
  markRead(userId: string, notificationId: string): Promise<void>;
  markAllRead(userId: string): Promise<void>;
  countRecipients(actorId: string, input: BroadcastInput): Promise<number>;
  sendBroadcast(actorId: string, input: BroadcastInput): Promise<Broadcast>;
  listBroadcasts(actorId: string): Promise<Broadcast[]>;
  /** User ids of recipients who have read a broadcast. Admin only. */
  broadcastReaders(actorId: string, broadcastId: string): Promise<string[]>;

  /** Stage 1 only. Wipes the phone data and loads the seed again. */
  resetDemoData(): Promise<void>;
}
