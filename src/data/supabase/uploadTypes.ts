/** Size limits for uploads. Photos are made smaller on the phone before upload to save data and storage. */
export const PHOTO_MAX_WIDTH = 1280;
export const AVATAR_MAX_WIDTH = 400;
export const JPEG_QUALITY = 0.7;

const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  webm: 'video/webm',
};

export function videoMime(uri: string): string {
  const m = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(uri);
  return VIDEO_MIME[m ? m[1].toLowerCase() : ''] ?? 'video/mp4';
}

const AUDIO_MIME: Record<string, string> = {
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  webm: 'audio/webm',
  weba: 'audio/webm',
  mp3: 'audio/mpeg',
};

/** Voice notes: m4a on phones, webm in the browser. blob: urls have no extension, so the caller may pass the type. */
export function audioMime(uri: string, fallback = 'audio/mp4'): string {
  const m = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(uri);
  return AUDIO_MIME[m ? m[1].toLowerCase() : ''] ?? fallback;
}

export interface PreparedUpload {
  bytes: ArrayBuffer;
  mime: string;
}
