/** Reads a picked file (a blob: url in the browser) so it can be uploaded. */
export async function readUpload(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  return res.arrayBuffer();
}
