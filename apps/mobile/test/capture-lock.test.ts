import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../src/auth/token-store';
import { capturePhotos, type CaptureDeps } from '../src/features/photos/capture';
import { createEncryptedPhotoFs } from '../src/features/photos/encrypted-photo-fs';
import { isSealed, nobleAes } from '../src/features/photos/photo-cipher';
import { createLockController, type AppStateSource } from '../src/lock/controller';
import { createVault } from '../src/lock/vault';
import { makeMemoryPhotoFs, makeMemoryViewStore } from './helpers/photo-fs';

/**
 * Android reports `background` while the camera or the gallery is open. Under "immediately" that used to
 * lock the app mid-capture, so the staging write failed and the shot was lost.
 */
async function setup() {
  const store = memoryStorage();
  let c = 1;
  const randomBytes = (n: number) => Uint8Array.from({ length: n }, () => (c = (c * 31 + 7) % 251));
  const vault = createVault({
    store,
    bio: {
      available: async () => false,
      save: async () => undefined,
      read: async () => ({ ok: false, reason: 'unavailable' }),
      remove: async () => undefined,
    },
    randomBytes,
    now: () => 0,
    kdf: { N: 16, r: 8, p: 1 },
  });
  let listener: ((s: 'active' | 'background') => void) | null = null;
  const appState: AppStateSource = (l) => {
    listener = l;
    return () => (listener = null);
  };
  const send = (s: 'active' | 'background') => listener?.(s);
  const lock = createLockController({ vault, appState, now: () => 0, purgeTemps: () => undefined });
  await vault.enable('123456');
  await vault.markPhotosSealed();
  await lock.init();
  await lock.unlockWithPin('123456');
  await lock.setAutoLockMs(0);
  const inner = makeMemoryPhotoFs();
  const fs = createEncryptedPhotoFs({
    inner,
    mode: () => lock.photoMode(),
    aes: nobleAes,
    randomBytes,
    views: makeMemoryViewStore(),
  });
  /** The camera: the app goes to the background while it is open and comes back after the shot. */
  const camera: CaptureDeps = {
    pick: async () => {
      await Promise.resolve(); // the camera opens after the call returns
      send('background');
      await Promise.resolve();
      return [{ uri: 'tmp/shot.jpg', width: 100, height: 100 }];
    },
    encode: async (uri, size) => {
      await Promise.resolve();
      return { uri: `${uri}.enc`, ...size };
    },
    readBytes: () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
    deleteTemp: () => undefined,
  };
  return { lock, send, inner, fs, camera };
}

describe('capture under the "immediately" auto-lock', () => {
  it('without a hold the background during the camera locks and the shot is lost', async () => {
    const { fs, camera, lock } = await setup();
    await expect(capturePhotos(camera, fs, 'camera')).rejects.toThrow();
    expect(lock.getState().status).toBe('locked');
  });

  it('with the hold the shot is staged sealed; a hold that ends in the background then locks', async () => {
    const { fs, camera, lock, inner, send } = await setup();
    // as PhotoPicker does: the whole capture (pick, re-encode, staging write) is one hold
    const photos = await lock.holdWhile(capturePhotos(camera, fs, 'camera'));
    expect(photos).toHaveLength(1);
    expect(isSealed(inner.files.staging.get(photos[0].id)!)).toBe(true);
    // the hold ended while still in the background: that counts as leaving the app now
    expect(lock.getState().status).toBe('locked');
    send('active');
    expect(lock.getState().status).toBe('locked');
  });

  it('with the hold and a return before it ends, the app stays unlocked', async () => {
    const { fs, camera, lock, send } = await setup();
    const back: CaptureDeps = {
      ...camera,
      encode: async (uri, size) => {
        send('active'); // the app is in front again while the shot is re-encoded
        return camera.encode(uri, size);
      },
    };
    const photos = await lock.holdWhile(capturePhotos(back, fs, 'camera'));
    expect(photos).toHaveLength(1);
    expect(lock.getState().status).toBe('unlocked');
  });
});
