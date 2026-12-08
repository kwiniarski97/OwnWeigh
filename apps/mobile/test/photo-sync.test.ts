import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { makeMemoryPhotoFs, makeMemoryViewStore } from './helpers/photo-fs';
import { ApiError, OfflineError } from '../src/api/errors';
import type { ApiClient } from '../src/api/client';
import {
  applyIncoming,
  insertOwn,
  markPushed,
  pendingCount,
  purgeInvisible,
  rejectedCount,
  softDeleteOwn,
} from '../src/db/repo';
import { photos } from '../src/db/schema';
import { createPhotoSync } from '../src/sync/photo-sync';
import {
  createEncryptedPhotoFs,
  PhotoLockedError,
  type PhotoKeyMode,
} from '../src/features/photos/encrypted-photo-fs';
import { nobleAes } from '../src/features/photos/photo-cipher';

const alice = newId();
const bob = newId();
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 0xff, 0xd9]);

const photo = (ownerId: string) => ({
  ownerId,
  takenAt: 1000,
  pose: null,
  sessionId: null,
  width: 1500,
  height: 2000,
});

function makeApi() {
  const uploads: string[] = [];
  const state = {
    uploadErr: null as Error | null,
    downloads: new Map<string, Uint8Array | null | Error>(),
  };
  const api = {
    uploadPhoto: vi.fn(async (id: string, bytes: Uint8Array) => {
      void bytes;
      uploads.push(id);
      if (state.uploadErr) throw state.uploadErr;
    }),
    downloadPhoto: vi.fn(async (id: string) => {
      const r = state.downloads.get(id);
      if (r instanceof Error) throw r;
      return r ?? null;
    }),
  };
  return { api: api as unknown as ApiClient, raw: api, uploads, state };
}

const row = (db: ReturnType<typeof makeTestDb>, id: string) =>
  db.select().from(photos).where(eq(photos.id, id)).get();

function setup() {
  const db = makeTestDb();
  const fs = makeMemoryPhotoFs();
  const fake = makeApi();
  const sync = createPhotoSync({ db, api: fake.api, me: alice, fs });
  /** My own photo with its file on this phone; `pushed` marks its record as accepted. */
  const own = (pushed = true) => {
    const rec = insertOwn(db, 'photos', photo(alice), 10);
    fs.write('own', rec.id, JPEG);
    if (pushed) markPushed(db, [{ id: rec.id, status: 'accepted', rev: 1 }], [rec]);
    return rec;
  };
  /** A photo record that came from the server (mine from another phone, or someone else's). */
  const incoming = (ownerId: string) => {
    const rec = insertOwn(makeTestDb(), 'photos', photo(ownerId), 10);
    applyIncoming(db, [rec]);
    return rec;
  };
  return { db, fs, fake, sync, own, incoming };
}

describe('photo sync', () => {
  it('uploads pending photos whose record is pushed, then marks synced', async () => {
    const { db, fake, sync, own } = setup();
    const p = own();
    await sync.run();
    expect(fake.uploads).toEqual([p.id]);
    expect(fake.raw.uploadPhoto.mock.calls[0][1]).toEqual(JPEG);
    expect(row(db, p.id)?.fileState).toBe('synced');
    expect(pendingCount(db, alice)).toBe(0);
  });

  it('does not upload while the record is dirty or quarantined', async () => {
    const { db, fake, sync, own } = setup();
    const dirty = own(false);
    const rejected = own(false);
    markPushed(
      db,
      [{ id: rejected.id, status: 'rejected', code: 'VALIDATION_FAILED' }],
      [rejected],
    );
    await sync.run();
    expect(fake.uploads).toEqual([]);
    expect(row(db, dirty.id)?.fileState).toBe('pending');
    expect(row(db, rejected.id)?.fileState).toBe('pending');
  });

  it('404 leaves the photo pending for the next run', async () => {
    const { db, fake, sync, own } = setup();
    const p = own();
    fake.state.uploadErr = new ApiError('PHOTO_NOT_FOUND', 404);
    await sync.run();
    expect(row(db, p.id)?.fileState).toBe('pending');
    expect(row(db, p.id)?.syncError).toBeNull();
    fake.state.uploadErr = null;
    await sync.run();
    expect(fake.uploads).toEqual([p.id, p.id]);
    expect(row(db, p.id)?.fileState).toBe('synced');
  });

  it.each([
    [413, 'PAYLOAD_TOO_LARGE', 'PAYLOAD_TOO_LARGE'],
    // A reverse proxy's 413 has no JSON body, so the client only knows the status.
    [413, 'INTERNAL', 'PAYLOAD_TOO_LARGE'],
    [415, 'UNSUPPORTED_MEDIA', 'UNSUPPORTED_MEDIA'],
  ] as const)('413 or 415 quarantines the photo (%i %s)', async (status, code, stored) => {
    const { db, fake, sync, own } = setup();
    const p = own();
    const before = rejectedCount(db);
    fake.state.uploadErr = new ApiError(code, status);
    await sync.run();
    expect(row(db, p.id)?.syncError).toBe(stored);
    expect(row(db, p.id)?.fileState).toBe('pending');
    expect(rejectedCount(db)).toBe(before + 1);
    // Quarantined: shown as rejected, no longer as pending.
    expect(pendingCount(db, alice)).toBe(0);
    await sync.run();
    expect(fake.uploads).toEqual([p.id]);
  });

  it('other upload errors propagate', async () => {
    const { fake, sync, own } = setup();
    own();
    fake.state.uploadErr = new OfflineError();
    await expect(sync.run()).rejects.toBeInstanceOf(OfflineError);
  });

  it('skips a pending photo whose file is not on this phone', async () => {
    const { db, fs, fake, sync, own } = setup();
    const p = own();
    fs.remove('own', p.id);
    await sync.run();
    expect(fake.uploads).toEqual([]);
    expect(row(db, p.id)?.fileState).toBe('pending');
  });

  it('downloads my remote photos into the own folder and marks synced', async () => {
    const { db, fs, fake, sync, incoming } = setup();
    const p = incoming(alice);
    const theirs = incoming(bob);
    fake.state.downloads.set(p.id, JPEG);
    await sync.run();
    expect(fs.files.own.get(p.id)).toEqual(JPEG);
    expect(row(db, p.id)?.fileState).toBe('synced');
    // other people's photos download on demand, not here
    expect(fake.raw.downloadPhoto).not.toHaveBeenCalledWith(theirs.id);
    expect(row(db, theirs.id)?.fileState).toBe('remote');
  });

  it('a failed download leaves the photo remote', async () => {
    const { db, fs, fake, sync, incoming } = setup();
    const missing = incoming(alice);
    const broken = incoming(alice);
    const fine = incoming(alice);
    fake.state.downloads.set(broken.id, new ApiError('INTERNAL', 500));
    fake.state.downloads.set(fine.id, JPEG);
    await sync.run();
    expect(row(db, missing.id)?.fileState).toBe('remote');
    expect(row(db, broken.id)?.fileState).toBe('remote');
    expect(fs.exists('own', missing.id)).toBe(false);
    expect(fs.exists('own', broken.id)).toBe(false);
    expect(row(db, fine.id)?.fileState).toBe('synced');
  });

  it('an offline download stops the remaining downloads without failing the run', async () => {
    const { db, fake, sync, incoming } = setup();
    const first = incoming(alice);
    const second = incoming(alice);
    fake.state.downloads.set(first.id, new OfflineError());
    fake.state.downloads.set(second.id, JPEG);
    await expect(sync.run()).resolves.toBeUndefined();
    expect(fake.raw.downloadPhoto).toHaveBeenCalledTimes(1);
    expect(row(db, second.id)?.fileState).toBe('remote');
  });

  it('sweep deletes cached files of photos no longer visible', async () => {
    const { db, fs, sync, incoming } = setup();
    const theirs = incoming(bob);
    fs.write('shared', theirs.id, JPEG);
    await sync.run();
    expect(fs.exists('shared', theirs.id)).toBe(true); // still visible: kept
    purgeInvisible(db, alice, []);
    await sync.run();
    expect(fs.exists('shared', theirs.id)).toBe(false);
  });

  it('an upload error still sweeps revoked cached files', async () => {
    const { db, fs, fake, sync, own, incoming } = setup();
    own();
    const theirs = incoming(bob);
    fs.write('shared', theirs.id, JPEG);
    purgeInvisible(db, alice, []);
    fake.state.uploadErr = new OfflineError();
    await expect(sync.run()).rejects.toBeInstanceOf(OfflineError);
    expect(fs.exists('shared', theirs.id)).toBe(false);
  });

  it('deleted own photo row → file swept', async () => {
    const { db, fs, sync, own } = setup();
    const keep = own();
    const gone = own();
    softDeleteOwn(db, 'photos', gone.id, 20);
    await sync.run();
    expect(fs.exists('own', gone.id)).toBe(false);
    expect(fs.exists('own', keep.id)).toBe(true);
  });

  it('sweep leaves the staging folder alone', async () => {
    const { fs, sync } = setup();
    fs.write('staging', 'draft', JPEG);
    await sync.run();
    expect(fs.exists('staging', 'draft')).toBe(true);
  });

  describe('with the app lock', () => {
    const KEY = new Uint8Array(32).fill(7);

    /** Photo sync over the encrypting fs, as the session wires it. */
    function lockedSetup() {
      const db = makeTestDb();
      const inner = makeMemoryPhotoFs();
      const state: { mode: PhotoKeyMode } = { mode: { kind: 'key', key: KEY } };
      const fs = createEncryptedPhotoFs({
        inner,
        mode: () => state.mode,
        aes: nobleAes,
        randomBytes: (n) => new Uint8Array(n).fill(3),
        views: makeMemoryViewStore(),
      });
      const fake = makeApi();
      const sync = createPhotoSync({ db, api: fake.api, me: alice, fs });
      return { db, inner, fs, state, fake, sync };
    }

    it('an upload that hits PhotoLockedError is not quarantined (syncError stays null) and the run rejects', async () => {
      const { db, fs, state, fake, sync } = lockedSetup();
      const rec = insertOwn(db, 'photos', photo(alice), 10);
      fs.write('own', rec.id, JPEG);
      markPushed(db, [{ id: rec.id, status: 'accepted', rev: 1 }], [rec]);
      state.mode = { kind: 'locked' };
      await expect(sync.run()).rejects.toBeInstanceOf(PhotoLockedError);
      expect(fake.uploads).toEqual([]);
      expect(row(db, rec.id)?.syncError).toBeNull();
      expect(row(db, rec.id)?.fileState).toBe('pending');
      expect(rejectedCount(db)).toBe(0);
      // the next run (unlocked) retries and uploads the plaintext
      state.mode = { kind: 'key', key: KEY };
      await sync.run();
      expect(fake.raw.uploadPhoto.mock.calls[0][1]).toEqual(JPEG);
      expect(row(db, rec.id)?.fileState).toBe('synced');
    });

    it('a download finished while locked writes nothing', async () => {
      const { db, inner, state, fake, sync } = lockedSetup();
      const rec = insertOwn(makeTestDb(), 'photos', photo(alice), 10);
      applyIncoming(db, [rec]);
      let finish: (b: Uint8Array) => void = () => undefined;
      fake.raw.downloadPhoto.mockImplementationOnce(
        () => new Promise<Uint8Array>((resolve) => (finish = resolve)),
      );
      const run = sync.run();
      await vi.waitFor(() => expect(fake.raw.downloadPhoto).toHaveBeenCalled());
      state.mode = { kind: 'locked' }; // locked while the download was in flight
      finish(JPEG);
      await expect(run).rejects.toBeInstanceOf(PhotoLockedError);
      expect(inner.files.own.size).toBe(0);
      expect(row(db, rec.id)?.fileState).toBe('remote');
      expect(row(db, rec.id)?.syncError).toBeNull();
      // the next run (unlocked) retries and stores it sealed
      state.mode = { kind: 'key', key: KEY };
      fake.state.downloads.set(rec.id, JPEG);
      await sync.run();
      expect(row(db, rec.id)?.fileState).toBe('synced');
      expect(inner.files.own.get(rec.id)).not.toEqual(JPEG);
    });
  });
});
