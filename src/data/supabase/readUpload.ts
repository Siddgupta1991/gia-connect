import { File } from 'expo-file-system';

/** Reads a picked file so it can be uploaded. */
export async function readUpload(uri: string): Promise<ArrayBuffer> {
  return new File(uri).arrayBuffer();
}
