import type { BroadcastInput, NewComplaintInput } from '../domain/engine';
import type {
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
 * Stage 1 is implemented by LocalRepository (AsyncStorage on the phone).
 * Stage 2 can swap in a SupabaseRepository with the same shape, without touching screens.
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

  // Auth and people
  login(username: string, password: string): Promise<PublicUser>;
  register(input: RegisterInput): Promise<PublicUser>;
  /** The user signed in on this phone, if any. */
  currentUser(): Promise<PublicUser | null>;
  logout(): Promise<void>;
  changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void>;
  /** Admin only. Makes a person a member or a moderator. */
  setRole(actorId: string, userId: string, role: Exclude<Role, 'admin'>): Promise<void>;
  /** Phone push notifications. No-ops where push is not available. */
  savePushToken(userId: string, token: string, platform: string): Promise<void>;
  removePushToken(token: string): Promise<void>;
  getUser(id: string): Promise<PublicUser | null>;
  listUsers(): Promise<PublicUser[]>;

  // Complaints (visibility rule applied here)
  listComplaints(viewerId: string): Promise<Complaint[]>;
  getComplaint(viewerId: string, complaintId: string): Promise<Complaint | null>;
  findSimilar(viewerId: string, category: CategoryId, location: string): Promise<Complaint[]>;
  locationSuggestions(): Promise<string[]>;
  createComplaint(actorId: string, input: NewComplaintInput): Promise<Complaint>;
  joinComplaint(actorId: string, complaintId: string): Promise<Complaint>;
  addPeople(actorId: string, complaintId: string, userIds: string[]): Promise<number>;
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
