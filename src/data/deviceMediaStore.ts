import { Directory, File, Paths } from 'expo-file-system';
import type { MediaStore } from './mediaStore';

const FOLDER = 'gia-media';

function folder(): Directory {
  const dir = new Directory(Paths.document, FOLDER);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function extension(uri: string): string {
  const m = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(uri);
  return m ? m[1].toLowerCase() : 'bin';
}

/** Copies picked files out of the picker's cache, which the phone may clear, into the app's documents. */
export const deviceMediaStore: MediaStore = {
  async keep(uri) {
    const dir = folder();
    if (uri.startsWith(dir.uri)) return uri;
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${extension(uri)}`;
    const target = new File(dir, name);
    new File(uri).copy(target);
    return target.uri;
  },
  async remove(uris) {
    const dir = folder();
    for (const uri of uris) {
      if (!uri.startsWith(dir.uri)) continue; // never touch files the app does not own
      try {
        const f = new File(uri);
        if (f.exists) f.delete();
      } catch {
        // Already gone.
      }
    }
  },
  async clear() {
    const dir = new Directory(Paths.document, FOLDER);
    try {
      if (dir.exists) dir.delete();
    } catch {
      // Nothing to clear.
    }
  },
};
