import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { audioMime, JPEG_QUALITY, videoMime, type PreparedUpload } from './uploadTypes';

/**
 * Reads a picked file for upload. Photos are scaled down to `maxWidth` and saved as JPEG
 * (a 4 MB phone photo becomes about 200 KB); videos are sent as they are.
 */
export async function prepareUpload(file: { kind: 'image' | 'video' | 'audio'; uri: string; width: number }, maxWidth: number): Promise<PreparedUpload> {
  if (file.kind === 'video') return { bytes: await new File(file.uri).arrayBuffer(), mime: videoMime(file.uri) };
  if (file.kind === 'audio') return { bytes: await new File(file.uri).arrayBuffer(), mime: audioMime(file.uri) };
  const ctx = ImageManipulator.manipulate(file.uri);
  if (!file.width || file.width > maxWidth) ctx.resize({ width: maxWidth });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
  return { bytes: await new File(out.uri).arrayBuffer(), mime: 'image/jpeg' };
}
