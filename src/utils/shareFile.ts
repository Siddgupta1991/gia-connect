import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Saves the bytes in the app's cache and opens the phone's share sheet (WhatsApp, Gmail, Drive...). */
export async function shareFile(name: string, bytes: Uint8Array, mimeType: string, title: string): Promise<void> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone');
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title, UTI: 'org.openxmlformats.spreadsheetml.sheet' });
}
