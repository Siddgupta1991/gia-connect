import type { AccountStatus, Complaint, User } from './types';

/** `status` is optional so callers that only know id and role (older data, tests) count as approved. */
type Viewer = Pick<User, 'id' | 'role'> & { status?: AccountStatus };

/** Only approved accounts may use the app. Pending, rejected, suspended and deleted accounts see nothing. */
export function isActive(user: { status?: AccountStatus }): boolean {
  return user.status === undefined || user.status === 'approved';
}

/** Admins and moderators run the association's work, so they can reach every member. */
export function isStaff(user: Viewer): boolean {
  return isActive(user) && (user.role === 'admin' || user.role === 'moderator');
}

/** True when the user is part of the complaint thread (raised it, joined it or was added). */
export function isInThread(userId: string, complaint: Complaint): boolean {
  return (
    complaint.createdBy === userId ||
    complaint.participantIds.includes(userId) ||
    complaint.joinedByIds.includes(userId)
  );
}

/**
 * Section 5 rule. A complaint is visible to the member who raised it, every admin,
 * and anyone added to it. Moderators see nothing by default.
 */
export function canViewComplaint(user: Viewer, complaint: Complaint): boolean {
  if (!isActive(user)) return false;
  if (user.role === 'admin') return true;
  return isInThread(user.id, complaint);
}

export function visibleComplaints(user: Viewer, complaints: Complaint[]): Complaint[] {
  return complaints.filter((c) => canViewComplaint(user, c));
}

/** Anyone already in the thread (and every admin) may add people while the complaint is not resolved. */
export function canAddPeople(user: Viewer, complaint: Complaint): boolean {
  return complaint.status !== 'resolved' && canViewComplaint(user, complaint);
}

export function canChat(user: Viewer, complaint: Complaint): boolean {
  return complaint.status !== 'resolved' && !complaint.chatDeleted && canViewComplaint(user, complaint);
}

/** Everyone who belongs to the thread, without duplicates. Admins are not included unless added. */
export function threadMemberIds(complaint: Complaint): string[] {
  return unique([complaint.createdBy, ...complaint.participantIds, ...complaint.joinedByIds]);
}

export function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

/**
 * Who may see someone's mobile number, email, address and membership number:
 * the person, admins and moderators, and members who share a complaint with them.
 */
export function canSeeContact(viewer: Viewer, personId: string, complaints: Complaint[]): boolean {
  if (viewer.id === personId) return true;
  if (!isActive(viewer)) return false;
  if (isStaff(viewer)) return true;
  return complaints.some((c) => isInThread(viewer.id, c) && isInThread(personId, c));
}

/** Who appears in the member directory for this viewer. */
export function canSeePerson(viewer: Viewer, person: Pick<User, 'id' | 'status'>): boolean {
  if (viewer.id === person.id) return true;
  if (!isActive(viewer)) return false;
  if (isStaff(viewer)) return true;
  return person.status === 'approved' || person.status === 'suspended' || person.status === 'deleted';
}

/**
 * What a viewer gets to see of a person: nothing for people they may not see, and no contact details
 * (mobile, email, address, membership number) unless canSeeContact allows it.
 */
export function personForViewer<P extends Pick<User, 'id' | 'status' | 'mobile' | 'email' | 'address' | 'membershipNo'>>(
  viewer: Viewer,
  person: P,
  complaints: Complaint[],
): P | null {
  if (!canSeePerson(viewer, person)) return null;
  if (canSeeContact(viewer, person.id, complaints)) return person;
  return { ...person, mobile: '', email: '', address: '', membershipNo: '' };
}
