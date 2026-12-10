import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { audioMime, JPEG_QUALITY, videoMime, type PreparedUpload } from './uploadTypes';

/** Browser version of prepareUpload: picked files are blob: urls. */
export async function prepareUpload(file: { kind: 'image' | 'video' | 'audio'; uri: string; width: number }, maxWidth: number): Promise<PreparedUpload> {
  if (file.kind === 'video') return { bytes: await (await fetch(file.uri)).arrayBuffer(), mime: videoMime(file.uri) };
  if (file.kind === 'audio') return { bytes: await (await fetch(file.uri)).arrayBuffer(), mime: audioMime(file.uri, 'audio/webm') };
  const ctx = ImageManipulator.manipulate(file.uri);
  if (!file.width || file.width > maxWidth) ctx.resize({ width: maxWidth });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
  return { bytes: await (await fetch(out.uri)).arrayBuffer(), mime: 'image/jpeg' };
}
