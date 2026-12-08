/**
 * Keeps photo and video files that complaints and messages refer to.
 * Stage 1 copies them into the app's own folder on the phone. Stage 2 would upload them instead.
 */
export interface MediaStore {
  /** Makes a lasting copy of a picked file and returns the uri to store. */
  keep(uri: string): Promise<string>;
  /** Deletes files. Missing files are ignored. */
  remove(uris: string[]): Promise<void>;
  /** Deletes every kept file. */
  clear(): Promise<void>;
}

/** Leaves files where they are. Used by tests and on the web preview. */
export const passThroughMediaStore: MediaStore = {
  keep: async (uri) => uri,
  remove: async () => undefined,
  clear: async () => undefined,
};
