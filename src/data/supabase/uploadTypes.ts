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

export interface PreparedUpload {
  bytes: ArrayBuffer;
  mime: string;
}
