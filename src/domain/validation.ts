export const LIMITS = {
  descriptionMin: 10,
  descriptionMax: 500,
  locationMin: 3,
  locationMax: 80,
  passwordMin: 6,
  broadcastTitleMax: 60,
  broadcastBodyMax: 240,
  messageMax: 1000,
  reasonMin: 5,
  attachmentsMax: 3,
  videoMaxSeconds: 30,
} as const;

/** Returns an error message, or null when the list is fine. */
export function validateAttachments(list: { kind: string; uri: string; durationMs: number | null }[]): string | null {
  if (list.length > LIMITS.attachmentsMax) return `Add up to ${LIMITS.attachmentsMax} photos or videos`;
  for (const a of list) {
    if (a.kind !== 'image' && a.kind !== 'video') return 'Only photos and videos can be added';
    if (!a.uri) return 'A photo or video could not be read';
    // One second of slack, because recorders round up.
    if (a.kind === 'video' && (a.durationMs ?? 0) > (LIMITS.videoMaxSeconds + 1) * 1000)
      return `Videos must be ${LIMITS.videoMaxSeconds} seconds or shorter`;
  }
  return null;
}

export interface RegisterInput {
  name: string;
  mobile: string;
  industryName: string;
  plotNo: string;
  username: string;
  password: string;
}

export type RegisterErrors = Partial<Record<keyof RegisterInput, string>>;

export function validateRegister(input: RegisterInput): RegisterErrors {
  const e: RegisterErrors = {};
  if (input.name.trim().length < 2) e.name = 'Enter your full name';
  if (!/^\d{10}$/.test(input.mobile.trim())) e.mobile = 'Enter a 10 digit mobile number';
  if (!input.industryName.trim()) e.industryName = 'Enter your industry name';
  if (!input.plotNo.trim()) e.plotNo = 'Enter your plot number';
  if (!/^[a-zA-Z0-9_.]{3,20}$/.test(input.username.trim()))
    e.username = 'Use 3 to 20 letters, numbers, dot or underscore';
  if (input.password.length < LIMITS.passwordMin)
    e.password = `Use at least ${LIMITS.passwordMin} characters`;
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
