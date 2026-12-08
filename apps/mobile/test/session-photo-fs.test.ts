import { describe, expect, it, vi } from 'vitest';
import { attachAccountPhotos } from '../src/auth/account-photos';
import { performSignOut, type SignOutDeps } from '../src/auth/sign-out';
import type { PhotoKeyMode } from '../src/features/photos/encrypted-photo-fs';
import { isSealed, nobleAes } from '../src/features/photos/photo-cipher';
import type { PhotoMigrator } from '../src/features/photos/photo-migration';
import { makeMemoryPhotoFs, makeMemoryViewStore } from './helpers/photo-fs';

const KEY = new Uint8Array(32).fill(7);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function setup() {
  const inner = makeMemoryPhotoFs();
  const views = makeMemoryViewStore();
  const state: { mode: PhotoKeyMode; migrator: PhotoMigrator | null } = {
    mode: { kind: 'key', key: KEY },
    migrator: null,
  };
  const lock = {
    photoMode: () => state.mode,
    setPhotoMigrator: vi.fn((m: PhotoMigrator | null) => void (state.migrator = m)),
    getPhotoMigrator: () => state.migrator,
  };
  const photos = attachAccountPhotos({
    inner,
    views,
    aes: nobleAes,
    randomBytes: (n) => new Uint8Array(n).fill(3),
    lock,
  });
  return { inner, views, state, lock, photos };
}

function signOutDeps(calls: string[], releasePhotos: () => void): SignOutDeps {
  return {
    pendingCount: () => 0,
    rejectedCount: () => 0,
    stopTriggers: () => void calls.push('stop'),
    disposeEngine: () => void calls.push('dispose'),
    releasePhotos,
    purgeTraces: async () => void calls.push('purge'),
    resetStatus: () => undefined,
    deleteDb: () => undefined,
    clearTokens: async () => undefined,
    clearAccount: async () => undefined,
    runHooks: async () => undefined,
  };
}

describe('account photos', () => {
  it('the account fs seals files with the lock key and reads them back', () => {
    const { inner, photos } = setup();
    photos.fs.write('own', 'a', JPEG);
    expect(isSealed(inner.files.own.get('a')!)).toBe(true);
    expect(photos.fs.read('own', 'a')).toEqual(JPEG);
  });

  it('the account fs follows the lock mode at call time', () => {
    const { inner, state, photos } = setup();
    state.mode = { kind: 'off' };
    photos.fs.write('own', 'a', JPEG);
    expect(inner.files.own.get('a')).toEqual(JPEG);
  });

  it('activating an account registers a migrator and signing out unregisters it', async () => {
    const { inner, state, lock, photos } = setup();
    expect(lock.setPhotoMigrator).toHaveBeenCalledTimes(1);
    expect(state.migrator).not.toBeNull();
    // the migrator works on the raw files of this account
    inner.files.own.set('a', JPEG);
    await state.migrator!.encryptAll(KEY);
    expect(isSealed(inner.files.own.get('a')!)).toBe(true);

    const calls: string[] = [];
    const done = await performSignOut(
      signOutDeps(calls, () => {
        calls.push('photos');
        photos.release();
      }),
      { force: true },
    );
    expect(done).toBe('done');
    expect(state.migrator).toBeNull();
    expect(lock.setPhotoMigrator).toHaveBeenLastCalledWith(null);
    // unregistered before the photo folders are purged
    expect(calls.indexOf('photos')).toBeLessThan(calls.indexOf('purge'));
  });

  it('release is idempotent', () => {
    const { lock, photos } = setup();
    photos.release();
    photos.release();
    expect(lock.setPhotoMigrator).toHaveBeenCalledTimes(2); // attach + one release
  });

  it('a late release of an old account leaves the next account migrator in place', () => {
    const { inner, views, state, lock, photos: first } = setup();
    const second = attachAccountPhotos({
      inner,
      views,
      aes: nobleAes,
      randomBytes: (n) => new Uint8Array(n).fill(3),
      lock,
    });
    const secondMigrator = state.migrator;
    expect(secondMigrator).not.toBeNull();
    first.release();
    expect(state.migrator).toBe(secondMigrator);
    second.release();
    expect(state.migrator).toBeNull();
  });
});
