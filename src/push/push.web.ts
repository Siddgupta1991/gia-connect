/** The web preview has no phone push. */
export async function registerPush(_userId: string): Promise<void> {}
export async function unregisterPush(): Promise<void> {}
export function onPushOpened(_open: (complaintId: string) => void): () => void {
  return () => {};
}
