import { describe, expect, it } from 'vitest';
import { LocalRepository, memoryStore } from '../src/data/localRepository';
import type { MediaStore } from '../src/data/mediaStore';
import * as E from '../src/domain/engine';
import type { AttachmentDraft } from '../src/domain/types';
import { seedDb, testCtx } from './helpers';

const photo = (n = 1): AttachmentDraft => ({ kind: 'image', uri: `file:///cache/p${n}.jpg`, width: 800, height: 600, durationMs: null });
const video = (seconds: number, n = 1): AttachmentDraft => ({
  kind: 'video',
  uri: `file:///cache/v${n}.mp4`,
  width: 720,
  height: 1280,
  durationMs: seconds * 1000,
});
const input = (attachments: AttachmentDraft[]) => ({
  category: 'water' as const,
  subCategory: 'Pipe leakage',
  location: 'Sector C lane 4',
  description: 'Water is leaking from the main pipe',
  attachments,
});

/** Records what the repository asks of the media store. */
function fakeMedia(failOn?: string) {
  const kept: string[] = [];
  const removed: string[] = [];
  let cleared = 0;
  const store: MediaStore = {
    async keep(uri) {
      if (uri === failOn) throw new Error('disk full');
      const out = uri.replace('/cache/', '/docs/');
      kept.push(out);
      return out;
    },
    async remove(uris) {
      removed.push(...uris);
    },
    async clear() {
      cleared++;
    },
  };
  return { store, kept, removed, cleared: () => cleared };
}

describe('attachments on complaints', () => {
  it('saves photos and videos with the complaint', () => {
    const db = seedDb();
    const c = E.createComplaint(db, testCtx(), 'u_member', input([photo(), video(20)]));
    expect(c.attachments).toHaveLength(2);
    expect(c.attachments![0]).toMatchObject({ kind: 'image', durationMs: null });
    expect(c.attachments![1]).toMatchObject({ kind: 'video', durationMs: 20000 });
    expect(c.attachments![0].id).not.toBe(c.attachments![1].id);
  });

  it('allows no attachments', () => {
    const c = E.createComplaint(seedDb(), testCtx(), 'u_member', input([]));
    expect(c.attachments).toEqual([]);
  });

  it('refuses more than three items', () => {
    expect(() => E.createComplaint(seedDb(), testCtx(), 'u_member', input([photo(1), photo(2), photo(3), photo(4)]))).toThrow(/up to 3/);
  });

  it('refuses videos longer than 30 seconds', () => {
    expect(() => E.createComplaint(seedDb(), testCtx(), 'u_member', input([video(45)]))).toThrow(/30 seconds/);
    expect(() => E.createComplaint(seedDb(), testCtx(), 'u_member', input([video(30.6)]))).not.toThrow();
  });
});

describe('attachments in chat', () => {
  it('a message may be only a photo, and the notification says so', () => {
    const db = seedDb();
    const m = E.sendMessage(db, testCtx(), 'u_member', 'c_101', '  ', [photo()]);
    expect(m.text).toBe('');
    expect(m.attachments).toHaveLength(1);
    const n = db.notifications.filter((x) => x.kind === 'new_message' && x.complaintId === 'c_101').at(-1)!;
    expect(n.body).toContain('Sent a photo');
    expect(n.toUserId).not.toBe('u_member');
  });

  it('an empty message with nothing attached is refused', () => {
    expect(() => E.sendMessage(seedDb(), testCtx(), 'u_member', 'c_101', ' ', [])).toThrow(/Type a message/);
  });

  it('summarises mixed media', () => {
    expect(E.mediaSummary([video(5)])).toBe('Sent a video');
    expect(E.mediaSummary([photo(), photo(2)])).toBe('Sent 2 photos');
    expect(E.mediaSummary([photo(), video(5)])).toBe('Sent 2 photos and videos');
  });

  it('resolving deletes the chat media but keeps the complaint photos', () => {
    const db = seedDb();
    const ctx = testCtx();
    E.sendMessage(db, ctx, 'u_member', 'c_101', 'Here it is', [photo(7), video(10, 8)]);
    expect(E.chatAttachmentUris(db, 'c_101')).toEqual(['file:///cache/p7.jpg', 'file:///cache/v8.mp4']);
    E.resolveComplaint(db, ctx, 'u_member', 'c_101');
    expect(E.chatAttachmentUris(db, 'c_101')).toEqual([]);
  });
});

describe('repository and media files', () => {
  it('copies picked files to lasting storage before saving', async () => {
    const media = fakeMedia();
    const repo = new LocalRepository(memoryStore(), testCtx(), media.store);
    await repo.init();
    const c = await repo.createComplaint('u_member', input([photo()]));
    expect(c.attachments![0].uri).toBe('file:///docs/p1.jpg');
    expect(media.kept).toEqual(['file:///docs/p1.jpg']);
  });

  it('removes copied files when the complaint is refused', async () => {
    const media = fakeMedia();
    const repo = new LocalRepository(memoryStore(), testCtx(), media.store);
    await repo.init();
    await expect(repo.createComplaint('u_member', { ...input([photo()]), location: 'x' })).rejects.toThrow();
    expect(media.removed).toEqual(['file:///docs/p1.jpg']);
  });

  it('removes partial copies when one file cannot be saved', async () => {
    const media = fakeMedia('file:///cache/p2.jpg');
    const repo = new LocalRepository(memoryStore(), testCtx(), media.store);
    await repo.init();
    await expect(repo.sendMessage('u_member', 'c_101', '', [photo(1), photo(2)])).rejects.toThrow(/Could not save/);
    expect(media.removed).toEqual(['file:///docs/p1.jpg']);
  });

  it('checks the limits before copying anything', async () => {
    const media = fakeMedia();
    const repo = new LocalRepository(memoryStore(), testCtx(), media.store);
    await repo.init();
    await expect(repo.sendMessage('u_member', 'c_101', '', [video(90)])).rejects.toThrow(/30 seconds/);
    expect(media.kept).toEqual([]);
  });

  it('deletes chat files on resolution and everything on reset', async () => {
    const media = fakeMedia();
    const repo = new LocalRepository(memoryStore(), testCtx(), media.store);
    await repo.init();
    await repo.sendMessage('u_member', 'c_101', 'Photo of the fix', [photo(5)]);
    await repo.resolveComplaint('u_member', 'c_101');
    expect(media.removed).toEqual(['file:///docs/p5.jpg']);
    await repo.resetDemoData();
    expect(media.cleared()).toBe(1);
  });
});
