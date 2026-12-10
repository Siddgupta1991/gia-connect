/**
 * Account rules: sign-up and approval, roles and admin handover, profile edits, deleting an account.
 * Shared by the offline repository and the server (`api` function), like the complaint rules in engine.ts.
 */
import { DomainError } from './errors';
import * as N from './notifications';
import type { AccountEventKind, Database, Role, User } from './types';
import {
  membershipKey,
  normEmail,
  normMembership,
  normMobile,
  validateProfile,
  validateRegister,
  type ProfileFields,
  type RegisterInput,
} from './validation';
import { isActive } from './visibility';


interface Ctx {
  now: () => string;
  id: () => string;
}

export type ProfileChanges = Partial<ProfileFields> & { photoUri?: string | null };

// ---------- Helpers ----------

function getUser(db: Database, id: string): User {
  const u = db.users.find((x) => x.id === id);
  if (!u || u.status === 'deleted') throw new DomainError('Person not found');
  return u;
}

/** The signed in person, who must be approved. */
export function getActiveActor(db: Database, actorId: string): User {
  const u = db.users.find((x) => x.id === actorId);
  if (!u) throw new DomainError('Please sign in again');
  if (!isActive(u)) throw new DomainError(inactiveMessage(u));
  return u;
}

export function inactiveMessage(u: Pick<User, 'status'>): string {
  switch (u.status) {
    case 'pending':
      return 'Your account is waiting for approval from the GIA office';
    case 'rejected':
      return 'Your account request was not approved. Contact the GIA office.';
    case 'suspended':
      return 'Your account is suspended. Contact the GIA office.';
    default:
      return 'This account is closed';
  }
}

function requireAdmin(db: Database, actorId: string): User {
  const a = getActiveActor(db, actorId);
  if (a.role !== 'admin') throw new DomainError('Only the admin can do this');
  return a;
}

function activeAdmins(db: Database): User[] {
  return db.users.filter((u) => u.role === 'admin' && u.status === 'approved');
}

function event(db: Database, ctx: Ctx, userId: string, kind: AccountEventKind, actorId: string | null, detail = '') {
  db.accountEvents.push({ id: ctx.id(), userId, kind, detail, actorId, createdAt: ctx.now() });
}

function notify(db: Database, ctx: Ctx, drafts: N.NotificationDraft[]) {
  db.notifications.push(...N.materialise(drafts, ctx.now(), ctx.id));
}

const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', moderator: 'Sub-admin', member: 'Member' };

/** Email, mobile and membership number each belong to one account. Deleted accounts free them. */
export function checkUnique(
  users: User[],
  fields: { email?: string; mobile?: string; membershipNo?: string },
  exceptId?: string,
) {
  const others = users.filter((u) => u.id !== exceptId && u.status !== 'deleted');
  if (fields.email !== undefined && others.some((u) => normEmail(u.email) === normEmail(fields.email!)))
    throw new DomainError('An account with this email already exists', 'email');
  if (fields.mobile !== undefined && others.some((u) => normMobile(u.mobile) === normMobile(fields.mobile!)))
    throw new DomainError('An account with this mobile number already exists', 'mobile');
  if (fields.membershipNo !== undefined && membershipKey(fields.membershipNo)) {
    const m = membershipKey(fields.membershipNo);
    if (others.some((u) => membershipKey(u.membershipNo) === m || (u.pendingMembershipNo && membershipKey(u.pendingMembershipNo) === m)))
      throw new DomainError('This membership number is already used by another account', 'membershipNo');
  }
}

function firstError(errors: Record<string, string | undefined>) {
  const first = Object.entries(errors).find(([, v]) => v);
  if (first) throw new DomainError(first[1] as string, first[0]);
}

/** A temporary password the admin reads out to a member: 4 letters and 4 digits, no look-alike characters. */
export function makeTempPassword(random: () => number = Math.random): string {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  const pick = (set: string) => set[Math.floor(random() * set.length)];
  return Array.from({ length: 4 }, () => pick(letters)).join('') + Array.from({ length: 4 }, () => pick(digits)).join('');
}

// ---------- Sign in and sign up ----------

export function login(db: Database, email: string, password: string): User {
  const u = db.users.find((x) => x.status !== 'deleted' && normEmail(x.email) === normEmail(email));
  if (!u || u.password !== password) throw new DomainError('Wrong email or password');
  return u;
}

/** New accounts are members waiting for the admin's approval. */
export function register(db: Database, ctx: Ctx, input: RegisterInput): User {
  firstError(validateRegister(input));
  checkUnique(db.users, input);
  const user: User = {
    id: ctx.id(),
    email: normEmail(input.email),
    password: input.password,
    name: input.name.trim(),
    mobile: normMobile(input.mobile),
    address: input.address.trim(),
    membershipNo: normMembership(input.membershipNo),
    industryName: input.industryName.trim(),
    designation: input.designation,
    plotNo: input.plotNo.trim(),
    photoUri: input.photoUri,
    role: 'member',
    status: 'pending',
    mustChangePassword: false,
    pendingIndustryName: null,
    pendingMembershipNo: null,
    createdAt: ctx.now(),
    approvedAt: null,
    approvedBy: null,
  };
  db.users.push(user);
  event(db, ctx, user.id, 'registered', user.id);
  notify(db, ctx, [N.memberRequest(db.users, user)]);
  return user;
}

export interface StaffInput {
  name: string;
  email: string;
  mobile: string;
  industryName: string;
  role: 'moderator' | 'admin';
}

/**
 * The admin creates a sub-admin (or another admin) directly. The account is active at once and the
 * person must replace the temporary password at first sign-in. The caller sets the password.
 */
export function createStaffAccount(db: Database, ctx: Ctx, actorId: string, input: StaffInput): User {
  const admin = requireAdmin(db, actorId);
  if (input.role !== 'moderator' && input.role !== 'admin') throw new DomainError('Pick a role');
  const fields: ProfileFields = { ...input, designation: 'staff', membershipNo: '', plotNo: '', address: '' };
  firstError(validateProfile(fields, true));
  checkUnique(db.users, { email: input.email, mobile: input.mobile });
  const now = ctx.now();
  const user: User = {
    id: ctx.id(),
    email: normEmail(input.email),
    password: '',
    name: input.name.trim(),
    mobile: normMobile(input.mobile),
    address: '',
    membershipNo: '',
    industryName: input.industryName.trim(),
    designation: 'staff',
    plotNo: '',
    photoUri: null,
    role: input.role,
    status: 'approved',
    mustChangePassword: true,
    pendingIndustryName: null,
    pendingMembershipNo: null,
    createdAt: now,
    approvedAt: now,
    approvedBy: admin.id,
  };
  db.users.push(user);
  event(db, ctx, user.id, 'registered', admin.id, `Created by ${admin.name} as ${ROLE_LABEL[input.role]}`);
  return user;
}

// ---------- Admin decisions ----------

export function approveMember(db: Database, ctx: Ctx, actorId: string, userId: string): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.status !== 'pending' && u.status !== 'rejected') throw new DomainError('This account is not waiting for approval');
  if (!u.photoUri) throw new DomainError('This person has not added a photo yet');
  u.status = 'approved';
  u.approvedAt = ctx.now();
  u.approvedBy = admin.id;
  event(db, ctx, u.id, 'approved', admin.id);
  notify(db, ctx, [N.accountApproved(u.id)]);
  return u;
}

export function rejectMember(db: Database, ctx: Ctx, actorId: string, userId: string, reason: string): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.status !== 'pending') throw new DomainError('This account is not waiting for approval');
  u.status = 'rejected';
  event(db, ctx, u.id, 'rejected', admin.id, reason.trim());
  return u;
}

export function suspendMember(db: Database, ctx: Ctx, actorId: string, userId: string, reason: string): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.id === admin.id) throw new DomainError('You cannot suspend yourself');
  if (u.role === 'admin') throw new DomainError('Change this admin to a member first');
  if (u.status !== 'approved') throw new DomainError('Only active accounts can be suspended');
  u.status = 'suspended';
  event(db, ctx, u.id, 'suspended', admin.id, reason.trim());
  return u;
}

export function reactivateMember(db: Database, ctx: Ctx, actorId: string, userId: string): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.status !== 'suspended') throw new DomainError('This account is not suspended');
  u.status = 'approved';
  event(db, ctx, u.id, 'reactivated', admin.id);
  notify(db, ctx, [N.accountApproved(u.id)]);
  return u;
}

/**
 * Changes someone else's role. Making someone admin adds a co-admin; the GIA office can have several.
 * An admin can be changed back to member or moderator while at least one other admin remains.
 */
export function setRole(db: Database, ctx: Ctx, actorId: string, userId: string, role: Role): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.id === admin.id) throw new DomainError('Use "Hand over admin" or "Step down" to change your own role');
  if (u.status !== 'approved') throw new DomainError('Only active accounts can get a new role');
  if (!['member', 'moderator', 'admin'].includes(role)) throw new DomainError('Pick a role');
  if (u.role === role) return u;
  const from = u.role;
  u.role = role;
  event(db, ctx, u.id, 'role_changed', admin.id, `${ROLE_LABEL[from]} to ${ROLE_LABEL[role]}`);
  notify(db, ctx, [N.roleChanged(u.id, role)]);
  return u;
}

/** The yearly change of President: the new person becomes admin and the old admin becomes a member. */
export function handOverAdmin(db: Database, ctx: Ctx, actorId: string, userId: string): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.id === admin.id) throw new DomainError('Pick the person who takes over');
  if (u.status !== 'approved') throw new DomainError('Only an active member can become admin');
  if (u.role !== 'admin') {
    event(db, ctx, u.id, 'admin_handover', admin.id, `${ROLE_LABEL[u.role]} to Admin, handed over by ${admin.name}`);
    u.role = 'admin';
    notify(db, ctx, [N.roleChanged(u.id, 'admin')]);
  }
  admin.role = 'member';
  event(db, ctx, admin.id, 'admin_handover', admin.id, `Admin to Member, handed over to ${u.name}`);
  return u;
}

/** An admin leaves the role without naming a successor, only when another admin remains. */
export function stepDown(db: Database, ctx: Ctx, actorId: string): User {
  const admin = requireAdmin(db, actorId);
  if (activeAdmins(db).filter((a) => a.id !== admin.id).length === 0)
    throw new DomainError('You are the only admin. Hand over admin to someone first.');
  admin.role = 'member';
  event(db, ctx, admin.id, 'role_changed', admin.id, 'Admin to Member, stepped down');
  return admin;
}

/** Records that the admin set a temporary password. The person must choose a new one at next sign-in. */
export function adminResetPassword(db: Database, ctx: Ctx, actorId: string, userId: string): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.id === admin.id) throw new DomainError('Use Change password for your own account');
  u.mustChangePassword = true;
  event(db, ctx, u.id, 'password_reset_by_admin', admin.id);
  return u;
}

// ---------- Profile ----------

/**
 * Saves profile changes. Company and membership number changes of an approved member wait for the admin;
 * everything else is saved at once. Returns whether something waits for approval.
 */
export function updateProfile(db: Database, ctx: Ctx, actorId: string, changes: ProfileChanges): { user: User; waiting: boolean } {
  const u = db.users.find((x) => x.id === actorId);
  if (!u || u.status === 'deleted' || u.status === 'rejected') throw new DomainError('This account is closed');
  const merged: ProfileFields = {
    name: changes.name ?? u.name,
    email: changes.email ?? u.email,
    mobile: changes.mobile ?? u.mobile,
    industryName: changes.industryName ?? u.industryName,
    designation: changes.designation ?? u.designation,
    membershipNo: changes.membershipNo ?? u.membershipNo,
    plotNo: changes.plotNo ?? u.plotNo,
    address: changes.address ?? u.address,
  };
  firstError(validateProfile(merged, u.role !== 'member'));
  checkUnique(
    db.users,
    {
      email: changes.email,
      mobile: changes.mobile,
      membershipNo: changes.membershipNo !== undefined && membershipKey(changes.membershipNo) !== membershipKey(u.membershipNo) ? changes.membershipNo : undefined,
    },
    u.id,
  );
  if (changes.photoUri === null) throw new DomainError('A profile photo is required', 'photoUri');

  u.name = merged.name.trim();
  u.email = normEmail(merged.email);
  u.mobile = normMobile(merged.mobile);
  u.designation = merged.designation;
  u.plotNo = merged.plotNo.trim();
  u.address = merged.address.trim();
  if (changes.photoUri) u.photoUri = changes.photoUri;

  const newCompany = merged.industryName.trim();
  const newMembership = normMembership(merged.membershipNo);
  const companyChanged = newCompany !== u.industryName;
  const membershipChanged = membershipKey(newMembership) !== membershipKey(u.membershipNo);
  let waiting = false;
  if (u.status === 'approved' && (companyChanged || membershipChanged)) {
    u.pendingIndustryName = companyChanged ? newCompany : null;
    u.pendingMembershipNo = membershipChanged ? newMembership : null;
    waiting = true;
    event(db, ctx, u.id, 'profile_change_requested', u.id, describeChange(u));
    notify(db, ctx, [N.profileChangeRequest(db.users, u)]);
  } else {
    u.industryName = newCompany;
    u.membershipNo = newMembership;
  }
  return { user: u, waiting: waiting || u.pendingIndustryName !== null || u.pendingMembershipNo !== null };
}

function describeChange(u: User): string {
  const parts: string[] = [];
  if (u.pendingIndustryName !== null) parts.push(`Company: ${u.industryName} to ${u.pendingIndustryName}`);
  if (u.pendingMembershipNo !== null) parts.push(`Membership no: ${u.membershipNo} to ${u.pendingMembershipNo}`);
  return parts.join('. ');
}

export function decideProfileChange(db: Database, ctx: Ctx, actorId: string, userId: string, approve: boolean): User {
  const admin = requireAdmin(db, actorId);
  const u = getUser(db, userId);
  if (u.pendingIndustryName === null && u.pendingMembershipNo === null) throw new DomainError('No change is waiting');
  const detail = describeChange(u);
  if (approve) {
    if (u.pendingMembershipNo !== null) checkUnique(db.users, { membershipNo: u.pendingMembershipNo }, u.id);
    if (u.pendingIndustryName !== null) u.industryName = u.pendingIndustryName;
    if (u.pendingMembershipNo !== null) u.membershipNo = u.pendingMembershipNo;
  }
  u.pendingIndustryName = null;
  u.pendingMembershipNo = null;
  event(db, ctx, u.id, approve ? 'profile_change_approved' : 'profile_change_rejected', admin.id, detail);
  notify(db, ctx, [N.profileChangeDecided(u.id, approve)]);
  return u;
}

/**
 * Closes the person's own account. Their complaints stay for the association's records under
 * "Deleted member"; contact details and photo are removed. The last admin must hand over first.
 * Returns the photo to delete from storage.
 */
export function deleteAccount(db: Database, ctx: Ctx, actorId: string): { photoUri: string | null } {
  const u = db.users.find((x) => x.id === actorId);
  if (!u || u.status === 'deleted') throw new DomainError('This account is already closed');
  if (u.role === 'admin' && u.status === 'approved' && activeAdmins(db).length <= 1)
    throw new DomainError('You are the only admin. Hand over admin before deleting your account.');
  const photoUri = u.photoUri;
  Object.assign(u, {
    name: 'Deleted member',
    email: '',
    password: '',
    mobile: '',
    address: '',
    membershipNo: '',
    industryName: '',
    plotNo: '',
    photoUri: null,
    role: 'member' as Role,
    status: 'deleted' as const,
    mustChangePassword: false,
    pendingIndustryName: null,
    pendingMembershipNo: null,
  });
  event(db, ctx, u.id, 'deleted', u.id);
  return { photoUri };
}
