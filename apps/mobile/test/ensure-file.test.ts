import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { makeMemoryPhotoFs } from './helpers/photo-fs';
import { OfflineError } from '../src/api/errors';
import type { ApiClient } from '../src/api/client';
import { applyIncoming, insertOwn } from '../src/db/repo';
import { photos } from '../src/db/schema';
import {
  cancelPhotoDownloads,
  ensureOwnPhotoFiles,
  ensurePhotoFile,
} from '../src/features/photos/ensure-file';

const me = newId();
const bob = newId();
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 0xff, 0xd9]);
const fields = (ownerId: string) => ({
  ownerId,
  takenAt: 1000,
  pose: null,
  sessionId: null,
  width: 1500,
  height: 2000,
});

function setup(download: (id: string) => Promise<Uint8Array | null> = () => Promise.resolve(JPEG)) {
  const db = makeTestDb();
  const fs = makeMemoryPhotoFs();
  const downloadPhoto = vi.fn(download);
  const api = { downloadPhoto } as unknown as ApiClient;
  const deps = { db, api, me, fs };
  /** A record that came from the server: someone else's, or mine from another phone (fileState remote). */
  const incoming = (ownerId: string) => {
    const rec = insertOwn(makeTestDb(), 'photos', fields(ownerId), 10);
    applyIncoming(db, [rec]);
    return db.select().from(photos).where(eq(photos.id, rec.id)).get()!;
  };
  return { db, fs, deps, downloadPhoto, incoming };
}

describe('ensurePhotoFile', () => {
  it('ensure: own cached file is ready without a request', async () => {
    const { db, fs, deps, downloadPhoto } = setup();
    const rec = insertOwn(db, 'photos', fields(me), 10);
    fs.write('own', rec.id, JPEG);
    const status = await ensurePhotoFile(deps, { id: rec.id, ownerId: me, fileState: 'pending' });
    expect(status).toEqual({ state: 'ready', uri: fs.uri('own', rec.id) });
    expect(downloadPhoto).not.toHaveBeenCalled();
  });

  it("ensure: other owner's photo downloads into shared folder once for concurrent calls", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { fs, deps, downloadPhoto, incoming } = setup(async () => {
      await gate;
      return JPEG;
    });
    const rec = incoming(bob);
    const a = ensurePhotoFile(deps, rec);
    const b = ensurePhotoFile(deps, rec);
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(downloadPhoto).toHaveBeenCalledTimes(1);
    expect(ra).toEqual({ state: 'ready', uri: fs.uri('shared', rec.id) });
    expect(rb).toEqual(ra);
    expect(fs.exists('shared', rec.id)).toBe(true);
    expect(fs.exists('own', rec.id)).toBe(false);
    // Once settled, a later call finds the cached file.
    expect(await ensurePhotoFile(deps, rec)).toEqual(ra);
    expect(downloadPhoto).toHaveBeenCalledTimes(1);
  });

  it('ensure: 404 → unavailable, offline → offline', async () => {
    const offline = setup(() => Promise.reject(new OfflineError()));
    const a = offline.incoming(bob);
    expect(await ensurePhotoFile(offline.deps, a)).toEqual({ state: 'offline' });
    const missing = setup(() => Promise.resolve(null));
    const b = missing.incoming(bob);
    expect(await ensurePhotoFile(missing.deps, b)).toEqual({ state: 'unavailable' });
    expect(missing.fs.exists('shared', b.id)).toBe(false);
    // A failed call is not remembered: the next call asks again.
    await ensurePhotoFile(missing.deps, b);
    expect(missing.downloadPhoto).toHaveBeenCalledTimes(2);
  });

  it('ensure: own remote photo downloads into own folder and becomes synced', async () => {
    const { db, fs, deps, incoming } = setup();
    const rec = incoming(me);
    expect(rec.fileState).toBe('remote');
    const status = await ensurePhotoFile(deps, rec);
    expect(status).toEqual({ state: 'ready', uri: fs.uri('own', rec.id) });
    expect(fs.exists('own', rec.id)).toBe(true);
    expect(db.select().from(photos).where(eq(photos.id, rec.id)).get()!.fileState).toBe('synced');
  });

  it('ensure: own pending photo without its file is unavailable and asks nothing', async () => {
    const { db, deps, downloadPhoto } = setup();
    const rec = insertOwn(db, 'photos', fields(me), 10);
    expect(await ensurePhotoFile(deps, { id: rec.id, ownerId: me, fileState: 'pending' })).toEqual({
      state: 'unavailable',
    });
    expect(downloadPhoto).not.toHaveBeenCalled();
  });

  it('ensure: a photo deleted or purged while downloading is not written', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { db, fs, deps, incoming } = setup(async () => {
      await gate;
      return JPEG;
    });
    const rec = incoming(bob);
    const pending = ensurePhotoFile(deps, rec);
    db.delete(photos).where(eq(photos.id, rec.id)).run();
    release();
    expect(await pending).toEqual({ state: 'unavailable' });
    expect(fs.exists('shared', rec.id)).toBe(false);
  });

  it('a download that finishes after sign-out cancels writes nothing; the next call downloads anew', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { fs, deps, downloadPhoto, incoming } = setup(async () => {
      await gate;
      return JPEG;
    });
    const rec = incoming(bob);
    const pending = ensurePhotoFile(deps, rec);
    cancelPhotoDownloads();
    const fresh = ensurePhotoFile(deps, rec);
    release();
    expect(await pending).toEqual({ state: 'unavailable' });
    expect(downloadPhoto).toHaveBeenCalledTimes(2);
    expect(await fresh).toEqual({ state: 'ready', uri: fs.uri('shared', rec.id) });
  });

  it('file or database errors resolve to unavailable instead of rejecting', async () => {
    const writes = setup();
    const a = writes.incoming(bob);
    writes.fs.write = () => {
      throw new Error('disk full');
    };
    expect(await ensurePhotoFile(writes.deps, a)).toEqual({ state: 'unavailable' });
    const reads = setup();
    const b = reads.incoming(bob);
    reads.fs.exists = () => {
      throw new Error('io');
    };
    expect(await ensurePhotoFile(reads.deps, b)).toEqual({ state: 'unavailable' });
  });
});

describe('ensureOwnPhotoFiles', () => {
  it('downloads every own photo that is remote and leaves the rest alone', async () => {
    const { db, fs, deps, downloadPhoto, incoming } = setup();
    const r1 = incoming(me);
    const r2 = incoming(me);
    const shared = incoming(bob);
    const local = insertOwn(db, 'photos', fields(me), 10);
    await ensureOwnPhotoFiles(deps);
    expect(fs.exists('own', r1.id) && fs.exists('own', r2.id)).toBe(true);
    expect(downloadPhoto).toHaveBeenCalledTimes(2);
    expect(fs.exists('shared', shared.id)).toBe(false);
    expect(fs.exists('own', local.id)).toBe(false);
  });

  it('never rejects when offline', async () => {
    const { deps, incoming } = setup(() => Promise.reject(new OfflineError()));
    incoming(me);
    await expect(ensureOwnPhotoFiles(deps)).resolves.toBeUndefined();
  });

  it('stops after the first offline result instead of trying every photo', async () => {
    const { deps, downloadPhoto, incoming } = setup(() => Promise.reject(new OfflineError()));
    incoming(me);
    incoming(me);
    incoming(me);
    await ensureOwnPhotoFiles(deps);
    expect(downloadPhoto).toHaveBeenCalledTimes(1);
  });
});
