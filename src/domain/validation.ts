import type { Designation } from './types';

export const LIMITS = {
  descriptionMin: 10,
  descriptionMax: 500,
  locationMin: 3,
  locationMax: 80,
  passwordMin: 8,
  addressMin: 10,
  addressMax: 200,
  broadcastTitleMax: 60,
  broadcastBodyMax: 240,
  messageMax: 1000,
  reasonMin: 5,
  attachmentsMax: 3,
  videoMaxSeconds: 30,
  voiceMaxSeconds: 180,
} as const;

/** Returns an error message, or null when the list is fine. */
export function validateAttachments(list: { kind: string; uri: string; durationMs: number | null }[]): string | null {
  if (list.length > LIMITS.attachmentsMax) return `Add up to ${LIMITS.attachmentsMax} photos, videos or voice notes`;
  for (const a of list) {
    if (a.kind !== 'image' && a.kind !== 'video' && a.kind !== 'audio') return 'Only photos, videos and voice notes can be added';
    if (!a.uri) return 'A photo or video could not be read';
    // One second of slack, because recorders round up.
    if (a.kind === 'video' && (a.durationMs ?? 0) > (LIMITS.videoMaxSeconds + 1) * 1000)
      return `Videos must be ${LIMITS.videoMaxSeconds} seconds or shorter`;
    if (a.kind === 'audio' && (a.durationMs ?? 0) > (LIMITS.voiceMaxSeconds + 1) * 1000)
      return 'Voice notes must be 3 minutes or shorter';
  }
  return null;
}

/** Fields a member fills in about themselves. All are required. */
export interface ProfileFields {
  name: string;
  email: string;
  mobile: string;
  industryName: string;
  designation: Designation;
  membershipNo: string;
  plotNo: string;
  address: string;
}

export interface RegisterInput extends ProfileFields {
  password: string;
  /** Profile photo taken with the front camera. */
  photoUri: string | null;
  /** "My details will be visible to..." must be ticked. */
  consent: boolean;
}

export type RegisterErrors = Partial<Record<keyof RegisterInput, string>>;

export const DESIGNATIONS: Designation[] = ['owner', 'manager', 'staff'];

export const normEmail = (s: string) => s.trim().toLowerCase();
/** Keeps the 10 digit Indian number: drops spaces, dashes, a leading +91, 91 or 0. */
export function normMobile(s: string): string {
  const d = s.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}
/** Stored form of a membership number: upper case, single spaces. */
export const normMembership = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ');
/** Two membership numbers are the same when their letters and digits match ("GIA-77" = "gia 77"). */
export const membershipKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** `staff`: sub-admins and admins, who may not be member companies, can leave membership, plot and address blank. */
export function validateProfile(input: ProfileFields, staff = false): Partial<Record<keyof ProfileFields, string>> {
  const e: Partial<Record<keyof ProfileFields, string>> = {};
  if (input.name.trim().length < 2) e.name = 'Enter your full name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normEmail(input.email))) e.email = 'Enter a valid email address';
  if (!/^[6-9]\d{9}$/.test(normMobile(input.mobile))) e.mobile = 'Enter a 10 digit mobile number';
  if (!input.industryName.trim()) e.industryName = 'Enter your company name';
  if (!DESIGNATIONS.includes(input.designation)) e.designation = 'Pick your designation';
  const mno = normMembership(input.membershipNo);
  if (!mno && !staff) e.membershipNo = 'Enter your GIA membership number';
  else if (mno.length > 30) e.membershipNo = 'Membership number is too long';
  if (!input.plotNo.trim() && !staff) e.plotNo = 'Enter your plot number';
  if (staff && !input.address.trim()) {
    // blank is fine for staff
  } else if (input.address.trim().length < LIMITS.addressMin) e.address = 'Enter your full address';
  else if (input.address.trim().length > LIMITS.addressMax) e.address = `Keep it under ${LIMITS.addressMax} characters`;
  return e;
}

export function validatePassword(pw: string): string | null {
  if (pw.length < LIMITS.passwordMin) return `Use at least ${LIMITS.passwordMin} characters`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use letters and at least one number';
  return null;
}

export function validateRegister(input: RegisterInput): RegisterErrors {
  const e: RegisterErrors = { ...validateProfile(input) };
  const pw = validatePassword(input.password);
  if (pw) e.password = pw;
  if (!input.photoUri) e.photoUri = 'Take a photo of yourself';
  if (!input.consent) e.consent = 'Please agree to continue';
  return e;
}

/** Returns an error message, or null when the point is a real coordinate. */
export function validateGeo(g: { lat: unknown; lng: unknown; accuracyM: unknown } | null | undefined): string | null {
  if (g == null) return null;
  const { lat, lng, accuracyM } = g;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng))
    return 'The GPS location could not be read';
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return 'The GPS location could not be read';
  if (accuracyM !== null && (typeof accuracyM !== 'number' || !Number.isFinite(accuracyM) || accuracyM < 0))
    return 'The GPS location could not be read';
  return null;
}

export function validateLocation(location: string): string | null {
  const t = location.trim();
  if (!t) return 'Tell us where the problem is';
  if (t.length < LIMITS.locationMin) return 'Add a little more detail';
  if (t.length > LIMITS.locationMax) return `Keep it under ${LIMITS.locationMax} characters`;
  return null;
}

export function validateDescription(text: string): string | null {
  const t = text.trim();
  if (t.length < LIMITS.descriptionMin) return `Write at least ${LIMITS.descriptionMin} characters`;
  if (t.length > LIMITS.descriptionMax) return `Keep it under ${LIMITS.descriptionMax} characters`;
  return null;
}
