import * as ImagePicker from 'expo-image-picker';
import type { AttachmentDraft } from '../domain/types';
import { LIMITS } from '../domain/validation';

export type PickSource = 'photo' | 'video' | 'library';

export interface PickResult {
  drafts: AttachmentDraft[];
  /** How many picked videos were too long and left out. */
  tooLong: number;
}

/** Shown to the user. Thrown when permission is refused or the camera is not available. */
export class PickError extends Error {}

const PHOTO_QUALITY = 0.6; // keeps photos around 300 to 800 KB

function toDraft(a: ImagePicker.ImagePickerAsset): AttachmentDraft {
  const video = a.type === 'video' || a.type === 'pairedVideo';
  return {
    kind: video ? 'video' : 'image',
    uri: a.uri,
    width: a.width,
    height: a.height,
    durationMs: video ? Math.round(a.duration ?? 0) : null,
  };
}

async function ensureCamera() {
  const p = await ImagePicker.requestCameraPermissionsAsync();
  if (!p.granted) {
    throw new PickError(
      p.canAskAgain ? 'Allow camera access to take photos and videos' : 'Camera access is off. Turn it on in your phone settings for GIA Connect.',
    );
  }
}

/** Opens the camera or the gallery. `remaining` is how many more items may be added. */
export async function pickMedia(source: PickSource, remaining: number): Promise<PickResult> {
  if (remaining <= 0) return { drafts: [], tooLong: 0 };
  let result: ImagePicker.ImagePickerResult;
  try {
    if (source === 'library') {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: remaining > 1,
        selectionLimit: remaining,
        quality: PHOTO_QUALITY,
        videoMaxDuration: LIMITS.videoMaxSeconds,
        exif: false,
      });
    } else {
      await ensureCamera();
      result = await ImagePicker.launchCameraAsync(
        source === 'photo'
          ? { mediaTypes: 'images', quality: PHOTO_QUALITY, exif: false }
          : {
              mediaTypes: 'videos',
              videoMaxDuration: LIMITS.videoMaxSeconds,
              videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
            },
      );
    }
  } catch (e) {
    if (e instanceof PickError) throw e;
    throw new PickError(source === 'library' ? 'Could not open your gallery' : 'Could not open the camera');
  }
  if (result.canceled) return { drafts: [], tooLong: 0 };

  const all = result.assets.map(toDraft);
  const limitMs = (LIMITS.videoMaxSeconds + 1) * 1000;
  const ok = all.filter((d) => d.kind === 'image' || (d.durationMs ?? 0) <= limitMs);
  return { drafts: ok.slice(0, remaining), tooLong: all.length - ok.length };
}

/**
 * Takes a profile photo with the front camera, cropped square. The gallery is not offered, so the photo
 * is of the person signing up. Returns null when cancelled.
 */
export async function takeSelfie(): Promise<AttachmentDraft | null> {
  let result: ImagePicker.ImagePickerResult;
  try {
    await ensureCamera();
    result = await ImagePicker.launchCameraAsync({
      mediaTypes: 'images',
      cameraType: ImagePicker.CameraType.front,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      exif: false,
    });
  } catch (e) {
    if (e instanceof PickError) throw e;
    throw new PickError('Could not open the camera');
  }
  if (result.canceled || !result.assets[0]) return null;
  return toDraft(result.assets[0]);
}
