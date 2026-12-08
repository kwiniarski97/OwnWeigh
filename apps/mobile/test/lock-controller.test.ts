import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../src/auth/token-store';
import { createLockController, type AppStateSource } from '../src/lock/controller';
import { createVault, type BiometricStore } from '../src/lock/vault';

const kdf = { N: 16, r: 8, p: 1 };

function setup() {
  const store = memoryStorage();
  const bioSaved = { v: null as string | null };
  const bio: BiometricStore = {
    available: async () => true,
    save: async (v) => void (bioSaved.v = v),
    read: async () =>
      bioSaved.v ? { ok: true, value: bioSaved.v } : { ok: false, reason: 'unavailable' },
    remove: async () => void (bioSaved.v = null),
  };
  const clock = { t: 1_000_000 };
  let c = 1;
  const randomBytes = (n: number) => Uint8Array.from({ length: n }, () => (c = (c * 31 + 7) % 251));
  const vault = createVault({ store, bio, randomBytes, now: () => clock.t, kdf });
  let listener: ((s: 'active' | 'background') => void) | null = null;
  const appState: AppStateSource = (l) => {
    listener = l;
    return () => {
      listener = null;
    };
  };
  const send = (s: 'active' | 'background') => listener?.(s);
  const purges = { n: 0, fail: false };
  const purgeTemps = () => {
    purges.n++;
    if (purges.fail) throw new Error('purge failed');
  };
  const make = () => createLockController({ vault, appState, now: () => clock.t, purgeTemps });
  return {
    vault,
    purges,
    bioSaved,
    clock,
    send,
    make,
    controller: make(),
    hasListener: () => listener !== null,
  };
}

/** A lock turned on by this version: its photos are marked sealed, so nothing migrates at unlock. */
async function unlocked() {
  const t = setup();
  await t.vault.enable('123456');
  await t.vault.markPhotosSealed();
  await t.controller.init();
  await t.controller.unlockWithPin('123456');
  return t;
}

describe('lock controller', () => {
  it('init with no lock gives off; with a lock gives locked (cold start is locked)', async () => {
    const a = setup();
    await a.controller.init();
    expect(a.controller.getState().status).toBe('off');
    const b = setup();
    await b.vault.enable('123456');
    await b.controller.init();
    expect(b.controller.getState().status).toBe('locked');
  });

  it('isLocked is true while loading and locked, false when off or unlocked', async () => {
    const t = setup();
    await t.vault.enable('123456');
    expect(t.controller.getState().status).toBe('loading');
    expect(t.controller.isLocked()).toBe(true);
    await t.controller.init();
    expect(t.controller.isLocked()).toBe(true);
    await t.controller.unlockWithPin('123456');
    expect(t.controller.isLocked()).toBe(false);
    const off = setup();
    await off.controller.init();
    expect(off.controller.isLocked()).toBe(false);
  });

  it('unlockWithPin success gives unlocked and a data key; wrong PIN stays locked', async () => {
    const t = setup();
    await t.vault.enable('123456');
    await t.controller.init();
    expect((await t.controller.unlockWithPin('000000')).ok).toBe(false);
    expect(t.controller.getState().status).toBe('locked');
    expect(t.controller.getDataKey()).toBeNull();
    expect((await t.controller.unlockWithPin('123456')).ok).toBe(true);
    expect(t.controller.getState().status).toBe('unlocked');
    expect(t.controller.getDataKey()).toHaveLength(32);
  });

  it('unlockWithBiometrics unlocks, and a dead copy shows bio broken', async () => {
    const t = await unlocked();
    expect(await t.controller.enableBiometrics()).toBe(true);
    t.controller.lockNow();
    expect((await t.controller.unlockWithBiometrics()).ok).toBe(true);
    expect(t.controller.getState().status).toBe('unlocked');
    t.controller.lockNow();
    t.bioSaved.v = null;
    expect(await t.controller.unlockWithBiometrics()).toEqual({ ok: false, reason: 'unavailable' });
    expect(t.controller.getState().bio).toBe('broken');
    expect(t.controller.getState().status).toBe('locked');
  });

  it('background for 31 s with the 30 s default locks on return; 29 s does not', async () => {
    const t = await unlocked();
    t.send('background');
    t.clock.t += 29_000;
    t.send('active');
    expect(t.controller.getState().status).toBe('unlocked');
    t.send('background');
    t.clock.t += 31_000;
    t.send('active');
    expect(t.controller.getState().status).toBe('locked');
  });

  it('immediate locks on the background event itself', async () => {
    const t = await unlocked();
    await t.controller.setAutoLockMs(0);
    t.send('background');
    expect(t.controller.getState().status).toBe('locked');
  });

  it('a clock that went backwards locks on return', async () => {
    const t = await unlocked();
    t.send('background');
    t.clock.t -= 5_000;
    t.send('active');
    expect(t.controller.getState().status).toBe('locked');
  });

  it('lockNow zero-fills the key bytes that were handed out', async () => {
    const t = await unlocked();
    const key = t.controller.getDataKey()!;
    expect(key.some((b) => b !== 0)).toBe(true);
    t.controller.lockNow();
    expect(key.every((b) => b === 0)).toBe(true);
    expect(t.controller.getDataKey()).toBeNull();
    expect(t.controller.getState().status).toBe('locked');
  });

  it('lock enabled while signed out: init still gives locked', async () => {
    const t = setup();
    await t.vault.enable('123456');
    await t.controller.init();
    expect(t.controller.getState().status).toBe('locked');
  });

  it('reset from locked ends off with no key, without a PIN', async () => {
    const t = setup();
    await t.vault.enable('123456');
    await t.controller.init();
    await t.controller.reset();
    expect(t.controller.getState().status).toBe('off');
    expect(t.controller.getDataKey()).toBeNull();
    expect(await t.vault.isEnabled()).toBe(false);
  });

  it('disable with the wrong PIN keeps the lock; with the right PIN ends off', async () => {
    const t = await unlocked();
    expect((await t.controller.disable('000000')).ok).toBe(false);
    expect(t.controller.getState().status).toBe('unlocked');
    expect(await t.vault.isEnabled()).toBe(true);
    expect((await t.controller.disable('123456')).ok).toBe(true);
    expect(t.controller.getState().status).toBe('off');
  });

  it('enable ends unlocked; changePin keeps working with the new PIN', async () => {
    const t = setup();
    await t.controller.init();
    await t.controller.enable('123456');
    expect(t.controller.getState().status).toBe('unlocked');
    expect((await t.controller.changePin('123456', '654321')).ok).toBe(true);
    t.controller.lockNow();
    expect((await t.controller.unlockWithPin('654321')).ok).toBe(true);
  });

  it('app state events are ignored while off', async () => {
    const t = setup();
    await t.controller.init();
    t.send('background');
    t.clock.t += 999_000;
    t.send('active');
    expect(t.controller.getState().status).toBe('off');
  });

  it('subscribe is notified on each transition and unsubscribes', async () => {
    const t = setup();
    await t.vault.enable('123456');
    let n = 0;
    const off = t.controller.subscribe(() => n++);
    await t.controller.init();
    const afterInit = n;
    expect(afterInit).toBeGreaterThan(0);
    await t.controller.unlockWithPin('123456');
    expect(n).toBeGreaterThan(afterInit);
    off();
    const frozen = n;
    t.controller.lockNow();
    expect(n).toBe(frozen);
  });

  it('dispose stops listening to app state', async () => {
    const t = setup();
    await t.controller.init();
    expect(t.hasListener()).toBe(true);
    t.controller.dispose();
    expect(t.hasListener()).toBe(false);
  });

  it('an unlock that finishes while the app is in the background still auto-locks on return', async () => {
    const t = setup();
    await t.vault.enable('123456');
    await t.controller.init();
    t.send('background');
    await t.controller.unlockWithPin('123456');
    t.clock.t += 31_000;
    t.send('active');
    expect(t.controller.getState().status).toBe('locked');
  });

  it('an unlock that finishes in the background locks at once with the immediate choice', async () => {
    const t = await unlocked();
    await t.controller.setAutoLockMs(0);
    t.controller.lockNow();
    t.send('background');
    await t.controller.unlockWithPin('123456');
    expect(t.controller.getState().status).toBe('locked');
  });

  it('an enable whose unlock is refused (app in the background, immediate) ends locked, not off', async () => {
    const t = setup();
    await t.controller.init();
    await t.controller.setAutoLockMs(0);
    t.send('background');
    await t.controller.enable('123456');
    expect(await t.vault.isEnabled()).toBe(true);
    expect(t.controller.getState().status).toBe('locked');
    expect(t.controller.getDataKey()).toBeNull();
  });

  it('disable and reset restore the default auto-lock, so a stale immediate never applies', async () => {
    const t = await unlocked();
    await t.controller.setAutoLockMs(0);
    expect((await t.controller.disable('123456')).ok).toBe(true);
    expect(t.controller.getState().autoLockMs).toBe(30_000);
    t.send('background');
    await t.controller.enable('123456');
    expect(t.controller.getState().status).toBe('unlocked');

    const r = await unlocked();
    await r.controller.setAutoLockMs(0);
    await r.controller.reset();
    expect(r.controller.getState().autoLockMs).toBe(30_000);
  });

  describe('decrypted temp purge (in the controller, synchronous)', () => {
    it('lockNow purges at once and bumps the views epoch', async () => {
      const t = await unlocked();
      const epoch = t.controller.getState().viewsEpoch;
      t.purges.n = 0;
      t.controller.lockNow();
      expect(t.purges.n).toBe(1);
      expect(t.controller.getState().viewsEpoch).toBe(epoch + 1);
    });

    it('immediate: the background event itself purges', async () => {
      const t = await unlocked();
      await t.controller.setAutoLockMs(0);
      t.purges.n = 0;
      t.send('background');
      expect(t.purges.n).toBeGreaterThanOrEqual(1);
      expect(t.controller.getState().status).toBe('locked');
    });

    it('a throwing purge is swallowed: the lock still locks and drops the key', async () => {
      const t = await unlocked();
      t.purges.fail = true;
      expect(() => t.controller.lockNow()).not.toThrow();
      expect(t.controller.getState().status).toBe('locked');
      expect(t.controller.getDataKey()).toBeNull();
    });

    it('disable and reset purge (the lock is off)', async () => {
      const t = await unlocked();
      t.purges.n = 0;
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(t.purges.n).toBe(1);
      const r = await unlocked();
      r.purges.n = 0;
      await r.controller.reset();
      expect(r.purges.n).toBe(1);
    });
  });

  describe('background purge and views epoch', () => {
    it('with a delay, going to the background purges at once but stays unlocked', async () => {
      const t = await unlocked();
      t.purges.n = 0;
      t.send('background');
      expect(t.purges.n).toBe(1);
      expect(t.controller.getState().status).toBe('unlocked');
    });

    it('the epoch is bumped on return, not while away (a re-resolve in the background would rebuild views)', async () => {
      const t = await unlocked();
      const epoch = t.controller.getState().viewsEpoch;
      t.send('background');
      expect(t.controller.getState().viewsEpoch).toBe(epoch);
      t.clock.t += 5_000;
      t.send('active');
      expect(t.controller.getState().status).toBe('unlocked');
      expect(t.controller.getState().viewsEpoch).toBe(epoch + 1);
    });

    it('a return after the delay locks (and purges again)', async () => {
      const t = await unlocked();
      t.send('background');
      t.purges.n = 0;
      t.clock.t += 31_000;
      t.send('active');
      expect(t.controller.getState().status).toBe('locked');
      expect(t.purges.n).toBe(1);
    });

    it('no purge on background while the lock is off', async () => {
      const t = setup();
      await t.controller.init();
      t.purges.n = 0;
      t.send('background');
      expect(t.purges.n).toBe(0);
    });
  });

  describe('holds (camera, gallery, share sheet)', () => {
    function deferred<T>() {
      let resolve!: (v: T) => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    it('immediate: a background during a hold neither locks nor purges', async () => {
      const t = await unlocked();
      await t.controller.setAutoLockMs(0);
      const d = deferred<string>();
      const held = t.controller.holdWhile(d.promise);
      t.purges.n = 0;
      t.send('background');
      expect(t.controller.getState().status).toBe('unlocked');
      expect(t.purges.n).toBe(0);
      t.send('active');
      d.resolve('shot');
      expect(await held).toBe('shot');
      expect(t.controller.getState().status).toBe('unlocked');
      expect(t.purges.n).toBe(0);
    });

    it('immediate: a hold that ends while still in the background locks and purges then', async () => {
      const t = await unlocked();
      await t.controller.setAutoLockMs(0);
      const d = deferred<void>();
      const held = t.controller.holdWhile(d.promise);
      t.send('background');
      t.purges.n = 0;
      d.resolve();
      await held;
      expect(t.controller.getState().status).toBe('locked');
      expect(t.purges.n).toBeGreaterThanOrEqual(1);
    });

    it('with a delay, a hold that ends in the background starts the delay at that moment', async () => {
      const t = await unlocked();
      const d = deferred<void>();
      const held = t.controller.holdWhile(d.promise);
      t.send('background');
      t.clock.t += 600_000; // a long camera session does not count
      t.purges.n = 0;
      d.resolve();
      await held;
      expect(t.controller.getState().status).toBe('unlocked');
      expect(t.purges.n).toBe(1);
      t.clock.t += 29_000;
      t.send('active');
      expect(t.controller.getState().status).toBe('unlocked');
      t.send('background');
      t.clock.t += 31_000;
      t.send('active');
      expect(t.controller.getState().status).toBe('locked');
    });

    it('overlapping holds: only the end of the last one evaluates the lock', async () => {
      const t = await unlocked();
      await t.controller.setAutoLockMs(0);
      const a = deferred<void>();
      const b = deferred<void>();
      const heldA = t.controller.holdWhile(a.promise);
      const heldB = t.controller.holdWhile(b.promise);
      t.send('background');
      a.resolve();
      await heldA;
      expect(t.controller.getState().status).toBe('unlocked');
      b.resolve();
      await heldB;
      expect(t.controller.getState().status).toBe('locked');
    });

    it('a rejected hold passes the error through and still ends the hold', async () => {
      const t = await unlocked();
      await t.controller.setAutoLockMs(0);
      const d = deferred<void>();
      const held = t.controller.holdWhile(d.promise);
      t.send('background');
      d.reject(new Error('cancelled'));
      await expect(held).rejects.toThrow('cancelled');
      expect(t.controller.getState().status).toBe('locked');
    });

    it('after a hold, a plain background locks again as usual', async () => {
      const t = await unlocked();
      await t.controller.setAutoLockMs(0);
      await t.controller.holdWhile(Promise.resolve());
      t.send('background');
      expect(t.controller.getState().status).toBe('locked');
    });
  });

  describe('photo key mode and migrations', () => {
    function fakeMigrator(t: ReturnType<typeof setup>) {
      const calls: string[] = [];
      const keys: Uint8Array[] = [];
      const m = {
        calls,
        keys,
        failEncrypt: false,
        failDecrypt: false,
        async encryptAll(key: Uint8Array) {
          calls.push('encryptAll');
          keys.push(key.slice());
          if (m.failEncrypt) throw new Error('disk full');
        },
        async decryptAll(key: Uint8Array) {
          calls.push('decryptAll');
          keys.push(key.slice());
          if (m.failDecrypt) throw new Error('disk full');
        },
      };
      const reset = t.vault.reset;
      t.vault.reset = async () => {
        calls.push('vault.reset');
        await reset();
      };
      t.controller.setPhotoMigrator(m);
      return m;
    }

    /** Holds every getMigration until release() is called. */
    function slowGetMigration(t: ReturnType<typeof setup>) {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const getMigration = t.vault.getMigration;
      t.vault.getMigration = async () => {
        await gate;
        return getMigration();
      };
      return { release };
    }
    const tick = () => new Promise((r) => setTimeout(r, 0));

    it('enable runs encryptAll with the data key and clears the flag', async () => {
      const t = setup();
      await t.controller.init();
      const m = fakeMigrator(t);
      await t.controller.enable('123456');
      expect(m.calls).toEqual(['encryptAll']);
      expect(m.keys[0]).toEqual(t.controller.getDataKey());
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('enable publishes the photo progress while it converts and clears it at the end', async () => {
      const t = setup();
      await t.controller.init();
      const seen: (string | null)[] = [];
      t.controller.subscribe(() => {
        const p = t.controller.getState().progress;
        const label = p ? `${p.kind} ${p.done}/${p.total}` : null;
        if (seen[seen.length - 1] !== label) seen.push(label);
      });
      t.controller.setPhotoMigrator({
        async encryptAll(_k, onProgress) {
          onProgress?.(0, 2);
          await tick();
          onProgress?.(1, 2);
          await tick();
          onProgress?.(2, 2);
        },
        decryptAll: async () => undefined,
      });
      await t.controller.enable('123456');
      expect(seen).toEqual([null, 'encrypt 0/2', 'encrypt 1/2', 'encrypt 2/2', null]);
      expect(t.controller.getState().progress).toBeNull();
    });

    it('nothing to convert shows no progress', async () => {
      const t = setup();
      await t.controller.init();
      const seen: unknown[] = [];
      t.controller.subscribe(() => seen.push(t.controller.getState().progress));
      t.controller.setPhotoMigrator({
        encryptAll: async (_k, onProgress) => onProgress?.(0, 0),
        decryptAll: async () => undefined,
      });
      await t.controller.enable('123456');
      expect(seen.every((p) => p === null)).toBe(true);
    });

    it('disable writes new photos plain while it decrypts, and reports decrypt progress', async () => {
      const t = await unlocked();
      const modes: string[] = [];
      let progress: unknown = null;
      t.controller.setPhotoMigrator({
        encryptAll: async () => undefined,
        async decryptAll(_k, onProgress) {
          onProgress?.(0, 1);
          progress = t.controller.getState().progress;
          modes.push(t.controller.photoMode().kind);
          await tick();
          onProgress?.(1, 1);
        },
      });
      expect(t.controller.photoMode().kind).toBe('key');
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(modes).toEqual(['off']);
      expect(progress).toEqual({ kind: 'decrypt', done: 0, total: 1 });
      expect(t.controller.getState().progress).toBeNull();
    });

    it('a failed decrypt goes back to sealing new photos', async () => {
      const t = await unlocked();
      t.controller.setPhotoMigrator({
        encryptAll: async () => undefined,
        decryptAll: async () => {
          await tick();
          throw new Error('bad file');
        },
      });
      const r = await t.controller.disable('123456');
      expect(r.ok).toBe(false);
      expect(t.controller.photoMode().kind).toBe('key');
    });

    it('a lock during a resume does not wipe the key the photos are sealed with', async () => {
      const t = setup();
      await t.vault.enable('123456');
      await t.controller.init();
      const used: Uint8Array[] = [];
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      t.controller.setPhotoMigrator({
        async encryptAll(k) {
          await gate;
          used.push(k.slice());
        },
        decryptAll: async () => undefined,
      });
      const unlocking = t.controller.unlockWithPin('123456');
      while (t.controller.getState().status !== 'unlocked') await tick();
      const dataKey = t.controller.getDataKey()!.slice();
      await tick();
      t.controller.lockNow();
      release();
      await unlocking;
      expect(used[0]).toEqual(dataKey);
      expect(await t.vault.photosSealed()).toBe(true);
      expect(t.controller.getState().progress).toBeNull();
    });

    it('enable marks the photos sealed only once encryptAll has completed', async () => {
      const t = setup();
      await t.controller.init();
      const m = fakeMigrator(t);
      m.failEncrypt = true;
      await t.controller.enable('123456');
      expect(await t.vault.photosSealed()).toBe(false);
      t.controller.lockNow();
      m.failEncrypt = false;
      await t.controller.unlockWithPin('123456');
      expect(await t.vault.photosSealed()).toBe(true);
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('enable with no account active does not mark the photos sealed', async () => {
      const t = setup();
      await t.controller.init();
      await t.controller.enable('123456');
      expect(await t.vault.photosSealed()).toBe(false);
    });

    it('a lock that is on with no marker and no flag (step-1 install) encrypts at unlock, then marks', async () => {
      const t = setup();
      await t.vault.enable('123456');
      await t.controller.init();
      const m = fakeMigrator(t);
      expect(await t.vault.getMigration()).toBeNull();
      expect(await t.vault.photosSealed()).toBe(false);
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['encryptAll']);
      expect(await t.vault.photosSealed()).toBe(true);
      expect(await t.vault.getMigration()).toBeNull();
      // marked: the next unlock runs nothing
      t.controller.lockNow();
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['encryptAll']);
    });

    it('a failing encryptAll for a missing marker leaves it unset and retries at the next unlock', async () => {
      const t = setup();
      await t.vault.enable('123456');
      await t.controller.init();
      const m = fakeMigrator(t);
      m.failEncrypt = true;
      await t.controller.unlockWithPin('123456');
      expect(await t.vault.photosSealed()).toBe(false);
      t.controller.lockNow();
      m.failEncrypt = false;
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['encryptAll', 'encryptAll']);
      expect(await t.vault.photosSealed()).toBe(true);
    });

    it('disable clears the marker with the wrap', async () => {
      const t = await unlocked();
      fakeMigrator(t);
      expect(await t.vault.photosSealed()).toBe(true);
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(await t.vault.photosSealed()).toBe(false);
    });

    it('enable with a throwing encryptAll still enables and keeps the flag', async () => {
      const t = setup();
      await t.controller.init();
      const m = fakeMigrator(t);
      m.failEncrypt = true;
      await t.controller.enable('123456');
      expect(t.controller.getState().status).toBe('unlocked');
      expect(await t.vault.isEnabled()).toBe(true);
      expect(await t.vault.getMigration()).toBe('encrypting');
    });

    it('the next unlock resumes a pending migration', async () => {
      const t = setup();
      await t.controller.init();
      const m = fakeMigrator(t);
      m.failEncrypt = true;
      await t.controller.enable('123456');
      const key = t.controller.getDataKey()!.slice();
      t.controller.lockNow();
      m.failEncrypt = false;
      m.calls.length = 0;
      m.keys.length = 0;
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['encryptAll']);
      expect(m.keys[0]).toEqual(key);
      expect(await t.vault.getMigration()).toBeNull();
      // nothing pending: the next unlock runs nothing
      t.controller.lockNow();
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['encryptAll']);
    });

    it('the next unlock with a decrypting flag re-encrypts (the lock is still on)', async () => {
      const t = await unlocked();
      expect(await t.controller.enableBiometrics()).toBe(true);
      const m = fakeMigrator(t);
      await t.vault.setMigration('decrypting');
      t.controller.lockNow();
      await t.controller.unlockWithBiometrics();
      expect(m.calls).toEqual(['encryptAll']);
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('enable with a vault.enable that throws clears the flag and rethrows', async () => {
      const t = setup();
      await t.controller.init();
      const m = fakeMigrator(t);
      const seen: (string | null)[] = [];
      const setMigration = t.vault.setMigration;
      t.vault.setMigration = async (f) => {
        seen.push(f);
        await setMigration(f);
      };
      await expect(t.controller.enable('12')).rejects.toThrow('invalid_pin');
      expect(seen).toEqual(['encrypting', null]);
      expect(await t.vault.getMigration()).toBeNull();
      expect(m.calls).toEqual([]);
      expect(t.controller.getState().status).toBe('off');
    });

    it('setPhotoMigrator while unlocked with a pending flag resumes once', async () => {
      const t = await unlocked();
      await t.vault.setMigration('encrypting');
      const m = fakeMigrator(t);
      await tick();
      expect(m.calls).toEqual(['encryptAll']);
      expect(await t.vault.getMigration()).toBeNull();
      t.controller.setPhotoMigrator(m);
      await tick();
      expect(m.calls).toEqual(['encryptAll']);
    });

    it('setPhotoMigrator while locked runs nothing', async () => {
      const t = await unlocked();
      await t.vault.setMigration('encrypting');
      t.controller.lockNow();
      const m = fakeMigrator(t);
      await tick();
      expect(m.calls).toEqual([]);
      expect(await t.vault.getMigration()).toBe('encrypting');
    });

    it('a resume still reading the flag when disable starts never seals after the decrypt', async () => {
      const t = setup();
      await t.vault.enable('123456');
      await t.vault.setMigration('encrypting');
      await t.controller.init();
      const m = fakeMigrator(t);
      const slow = slowGetMigration(t);
      const unlocking = t.controller.unlockWithPin('123456');
      while (t.controller.getState().status !== 'unlocked') await tick();
      const disabling = t.controller.disable('123456');
      await new Promise((r) => setTimeout(r, 50)); // time for an unguarded disable to decrypt
      slow.release();
      await unlocking;
      expect((await disabling).ok).toBe(true);
      // the resume sees the disable and stands down: nothing is sealed after (or before) the decrypt
      expect(m.calls).toEqual(['decryptAll', 'vault.reset']);
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('a resume whose flag read lands while disable checks the PIN stands down', async () => {
      const t = setup();
      await t.vault.enable('123456');
      await t.vault.setMigration('encrypting');
      await t.controller.init();
      const m = fakeMigrator(t);
      const slow = slowGetMigration(t);
      const unlocking = t.controller.unlockWithPin('123456');
      while (t.controller.getState().status !== 'unlocked') await tick();
      // hold the disable's PIN check so the resume's flag read resolves in the middle of the disable
      let releasePin!: () => void;
      const pinGate = new Promise<void>((r) => (releasePin = r));
      const unlockWithPin = t.vault.unlockWithPin;
      t.vault.unlockWithPin = async (pin) => {
        await pinGate;
        return unlockWithPin(pin);
      };
      const disabling = t.controller.disable('123456');
      await tick();
      slow.release();
      await tick();
      releasePin();
      await unlocking;
      expect((await disabling).ok).toBe(true);
      expect(m.calls).toEqual(['decryptAll', 'vault.reset']);
    });

    it('a lock and an unlock landing after the decrypt of a failing disable keep photo mode off', async () => {
      const t = await unlocked();
      expect(await t.controller.enableBiometrics()).toBe(true);
      const m = fakeMigrator(t);
      let releaseReset!: () => void;
      const resetGate = new Promise<void>((r) => (releaseReset = r));
      t.vault.reset = async () => {
        await resetGate;
        throw new Error('keystore');
      };
      const disabling = t.controller.disable('123456');
      while (m.calls.length === 0) await tick();
      t.controller.lockNow();
      await t.controller.unlockWithBiometrics();
      expect(t.controller.photoMode()).toEqual({ kind: 'off' });
      releaseReset();
      expect(await disabling).toMatchObject({ ok: false, reason: 'photos' });
      expect(t.controller.photoMode()).toEqual({ kind: 'off' });
      // the wrap is intact: the photos are sealed again at once
      expect(m.calls).toEqual(['decryptAll', 'encryptAll']);
    });

    it('an unlock that lands while disable runs does not resume a migration', async () => {
      const t = await unlocked();
      expect(await t.controller.enableBiometrics()).toBe(true);
      const m = fakeMigrator(t);
      await t.vault.setMigration('encrypting');
      const disabling = t.controller.disable('123456');
      await t.controller.unlockWithBiometrics();
      expect((await disabling).ok).toBe(true);
      expect(m.calls).toEqual(['decryptAll', 'vault.reset']);
    });

    it('a failing resume is swallowed, keeps the flag and is retried at the next unlock', async () => {
      const t = setup();
      await t.vault.enable('123456');
      await t.vault.setMigration('encrypting');
      await t.controller.init();
      const m = fakeMigrator(t);
      m.failEncrypt = true;
      expect((await t.controller.unlockWithPin('123456')).ok).toBe(true);
      expect(t.controller.getState().status).toBe('unlocked');
      expect(await t.vault.getMigration()).toBe('encrypting');
      t.controller.lockNow();
      m.failEncrypt = false;
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['encryptAll', 'encryptAll']);
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('two unlocks at once resume the migration only once', async () => {
      const t = await unlocked();
      expect(await t.controller.enableBiometrics()).toBe(true);
      const m = fakeMigrator(t);
      await t.vault.setMigration('encrypting');
      t.controller.lockNow();
      const slow = slowGetMigration(t); // every unlock is done before the flag is read
      setTimeout(slow.release, 50);
      await Promise.all([
        t.controller.unlockWithBiometrics(),
        t.controller.unlockWithBiometrics(),
        t.controller.unlockWithPin('123456'),
      ]);
      expect(m.calls).toEqual(['encryptAll']);
    });

    it('disable decrypts before the wrap is deleted', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      let flagDuringDecrypt: string | null = null;
      const decryptAll = m.decryptAll;
      m.decryptAll = async (key) => {
        void t.vault.getMigration().then((f) => (flagDuringDecrypt = f));
        await decryptAll(key);
      };
      const r = await t.controller.disable('123456');
      expect(r.ok).toBe(true);
      expect(m.calls).toEqual(['decryptAll', 'vault.reset']);
      expect(flagDuringDecrypt).toBe('decrypting');
      expect(await t.vault.getMigration()).toBeNull();
      expect(await t.vault.isEnabled()).toBe(false);
      expect(t.controller.getState().status).toBe('off');
      expect(t.controller.getDataKey()).toBeNull();
    });

    it('disable with a throwing decryptAll returns reason photos, re-encrypts, status stays unlocked, wrap kept', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      m.failDecrypt = true;
      expect(await t.controller.disable('123456')).toEqual({
        ok: false,
        reason: 'photos',
        retryAfterMs: 0,
      });
      // what was decrypted before the failure is sealed again with the same key
      expect(m.calls).toEqual(['decryptAll', 'encryptAll']);
      expect(m.keys[1]).toEqual(t.controller.getDataKey());
      expect(t.controller.getState().status).toBe('unlocked');
      expect(t.controller.getDataKey()).toHaveLength(32);
      expect(t.controller.photoMode().kind).toBe('key');
      expect(await t.vault.isEnabled()).toBe(true);
      expect(await t.vault.getMigration()).toBe('decrypting');
      m.failDecrypt = false;
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(t.controller.getState().status).toBe('off');
    });

    it('reset failing keeps the lock, leaves the flag decrypting and photo mode off; the next unlock re-encrypts', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      const reset = t.vault.reset;
      t.vault.reset = async () => {
        throw new Error('keystore');
      };
      expect(await t.controller.disable('123456')).toMatchObject({ ok: false, reason: 'photos' });
      // the wrap is intact, so the decrypted photos are sealed again at once (best effort)
      expect(m.calls).toEqual(['decryptAll', 'encryptAll']);
      expect(t.controller.getState().status).toBe('unlocked');
      expect(await t.vault.isEnabled()).toBe(true);
      expect(await t.vault.getMigration()).toBe('decrypting');
      // new writes stay plaintext until the next lock or unlock (the documented mixed-folder state)
      expect(t.controller.photoMode()).toEqual({ kind: 'off' });
      t.vault.reset = reset;
      t.controller.lockNow();
      expect(t.controller.photoMode()).toEqual({ kind: 'locked' });
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['decryptAll', 'encryptAll', 'encryptAll']);
      expect(t.controller.photoMode().kind).toBe('key');
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('reset and isEnabled both throwing after the decrypt: photo mode stays off, nothing is sealed', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      t.vault.reset = async () => {
        throw new Error('keystore');
      };
      t.vault.isEnabled = async () => {
        throw new Error('keystore');
      };
      expect(await t.controller.disable('123456')).toMatchObject({ ok: false, reason: 'photos' });
      // the wrap may be gone: never seal under a key that may no longer be recoverable
      expect(m.calls).toEqual(['decryptAll']);
      expect(t.controller.photoMode()).toEqual({ kind: 'off' });
    });

    it('a reset that deleted the wrap and then failed still ends off, never back to sealing', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      const reset = t.vault.reset;
      t.vault.reset = async () => {
        await reset();
        throw new Error('bio remove failed');
      };
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(m.calls).toEqual(['decryptAll', 'vault.reset']);
      expect(t.controller.getState().status).toBe('off');
      expect(t.controller.photoMode()).toEqual({ kind: 'off' });
    });

    it('photo writes between the decrypt and the wrap delete are plaintext', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      const modes: string[] = [];
      const setMigration = t.vault.setMigration;
      t.vault.setMigration = async (f) => {
        modes.push(t.controller.photoMode().kind);
        await setMigration(f);
      };
      const reset = t.vault.reset;
      t.vault.reset = async () => {
        modes.push(t.controller.photoMode().kind);
        await reset();
      };
      await t.controller.disable('123456');
      expect(m.calls).toEqual(['decryptAll', 'vault.reset']);
      // before the decrypt: key (decryptAll still converts what is written); after it: off
      expect(modes).toEqual(['key', 'off']);
    });

    it('a failing re-encrypt after a failed disable is swallowed; the flag stays for the next unlock', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      m.failDecrypt = true;
      m.failEncrypt = true;
      expect(await t.controller.disable('123456')).toMatchObject({ ok: false, reason: 'photos' });
      expect(m.calls).toEqual(['decryptAll', 'encryptAll']);
      expect(await t.vault.getMigration()).toBe('decrypting');
      m.failEncrypt = false;
      t.controller.lockNow();
      await t.controller.unlockWithPin('123456');
      expect(m.calls).toEqual(['decryptAll', 'encryptAll', 'encryptAll']);
      expect(await t.vault.getMigration()).toBeNull();
    });

    it('a wrong PIN on disable decrypts nothing', async () => {
      const t = await unlocked();
      const m = fakeMigrator(t);
      expect(await t.controller.disable('000000')).toMatchObject({
        ok: false,
        reason: 'wrong_pin',
      });
      expect(m.calls).toEqual([]);
      expect(await t.vault.getMigration()).toBeNull();
      expect(await t.vault.isEnabled()).toBe(true);
    });

    it('disable with no migrator still sets the flag, reset clears it, and the lock ends off', async () => {
      const t = await unlocked();
      const seen: (string | null)[] = [];
      const setMigration = t.vault.setMigration;
      t.vault.setMigration = async (m) => {
        seen.push(m);
        await setMigration(m);
      };
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(seen).toEqual(['decrypting']);
      expect(await t.vault.getMigration()).toBeNull();
      expect(t.controller.getState().status).toBe('off');
    });

    it('photoMode follows status (off, locked, key)', async () => {
      const t = setup();
      await t.vault.enable('123456');
      expect(t.controller.photoMode()).toEqual({ kind: 'locked' }); // loading
      await t.controller.init();
      expect(t.controller.photoMode()).toEqual({ kind: 'locked' });
      await t.controller.unlockWithPin('123456');
      const mode = t.controller.photoMode();
      expect(mode.kind).toBe('key');
      expect(mode.kind === 'key' && mode.key).toBe(t.controller.getDataKey());
      expect((await t.controller.disable('123456')).ok).toBe(true);
      expect(t.controller.photoMode()).toEqual({ kind: 'off' });
    });

    it('locked controller never exposes a key in photoMode', async () => {
      const t = await unlocked();
      t.controller.lockNow();
      expect(t.controller.photoMode()).toEqual({ kind: 'locked' });
      expect(await t.controller.unlockWithPin('000000')).toMatchObject({ ok: false });
      expect(t.controller.photoMode()).toEqual({ kind: 'locked' });
    });

    describe('database migrator', () => {
      function fakeDb(t: ReturnType<typeof setup>, m: ReturnType<typeof fakeMigrator>) {
        const db = {
          failSeal: false,
          failUnseal: false,
          keys: [] as Uint8Array[],
          modesDuring: [] as string[],
          async seal(key: Uint8Array) {
            m.calls.push('db.seal');
            db.keys.push(key.slice());
            db.modesDuring.push(t.controller.dbMode().kind);
            if (db.failSeal) throw new Error('disk full');
          },
          async unseal(key: Uint8Array) {
            m.calls.push('db.unseal');
            db.keys.push(key.slice());
            db.modesDuring.push(t.controller.dbMode().kind);
            if (db.failUnseal) throw new Error('disk full');
          },
        };
        t.controller.setDbMigrator(db);
        return db;
      }

      it('enable seals the database after the photos', async () => {
        const t = setup();
        await t.controller.init();
        const m = fakeMigrator(t);
        const db = fakeDb(t, m);
        await t.controller.enable('123456');
        expect(m.calls).toEqual(['encryptAll', 'db.seal']);
        expect(db.keys[0]).toEqual(t.controller.getDataKey());
      });

      it('a lock landing during enable after the photos does not wipe the key the db seal gets', async () => {
        const t = setup();
        await t.controller.init();
        const m = fakeMigrator(t);
        const db = fakeDb(t, m);
        let seen: Uint8Array | null = null;
        const mark = t.vault.markPhotosSealed;
        t.vault.markPhotosSealed = async () => {
          seen = t.controller.getDataKey()?.slice() ?? null;
          t.controller.lockNow();
          await mark();
        };
        await t.controller.enable('123456');
        expect(seen).not.toBeNull();
        expect(db.keys[0]).toEqual(seen);
        expect(db.keys[0].some((b) => b !== 0)).toBe(true);
      });

      it('enable with a throwing db seal still enables', async () => {
        const t = setup();
        await t.controller.init();
        const m = fakeMigrator(t);
        fakeDb(t, m).failSeal = true;
        await expect(t.controller.enable('123456')).resolves.toBeUndefined();
        expect(t.controller.getState().status).toBe('unlocked');
        expect(await t.vault.isEnabled()).toBe(true);
        expect(t.controller.dbMode().kind).toBe('key');
      });

      it('disable unseals the database before vault.reset', async () => {
        const t = await unlocked();
        const m = fakeMigrator(t);
        const db = fakeDb(t, m);
        const r = await t.controller.disable('123456');
        expect(r.ok).toBe(true);
        expect(m.calls).toEqual(['decryptAll', 'db.unseal', 'vault.reset']);
        expect(db.keys).toHaveLength(1);
        expect(t.controller.dbMode()).toEqual({ kind: 'off' });
      });

      it('disable with a throwing unseal returns reason database, keeps the wrap and re-seals the photos', async () => {
        const t = await unlocked();
        const m = fakeMigrator(t);
        fakeDb(t, m).failUnseal = true;
        expect(await t.controller.disable('123456')).toEqual({
          ok: false,
          reason: 'database',
          retryAfterMs: 0,
        });
        expect(m.calls).toEqual(['decryptAll', 'db.unseal', 'encryptAll']);
        expect(await t.vault.isEnabled()).toBe(true);
        expect(t.controller.getState().status).toBe('unlocked');
        expect(t.controller.dbMode().kind).toBe('key');
      });

      it('a wrong PIN on disable touches no database', async () => {
        const t = await unlocked();
        const m = fakeMigrator(t);
        fakeDb(t, m);
        expect((await t.controller.disable('000000')).ok).toBe(false);
        expect(m.calls).toEqual([]);
      });

      it('dbMode follows status and never exposes a key while locked', async () => {
        const t = setup();
        await t.controller.init();
        expect(t.controller.dbMode()).toEqual({ kind: 'off' });
        await t.controller.enable('123456');
        const mode = t.controller.dbMode();
        expect(mode.kind === 'key' && mode.key).toBe(t.controller.getDataKey());
        t.controller.lockNow();
        expect(t.controller.dbMode()).toEqual({ kind: 'locked' });
        expect(await t.controller.unlockWithPin('000000')).toMatchObject({ ok: false });
        expect(t.controller.dbMode()).toEqual({ kind: 'locked' });
      });

      it('dbMode is locked while an enable or a disable runs, and listeners hear when it ends', async () => {
        const t = setup();
        await t.controller.init();
        const m = fakeMigrator(t);
        const db = fakeDb(t, m);
        const seen: string[] = [];
        t.controller.subscribe(() => seen.push(t.controller.dbMode().kind));
        await t.controller.enable('123456');
        expect(seen.at(-1)).toBe('key');
        db.failUnseal = true;
        seen.length = 0;
        await t.controller.disable('123456');
        expect(db.modesDuring).toEqual(['locked', 'locked']);
        expect(seen.at(-1)).toBe('key');
        db.failUnseal = false;
        await t.controller.disable('123456');
        expect(seen.at(-1)).toBe('off');
      });

      it('disable with no db migrator (signed out) still turns the lock off', async () => {
        const t = await unlocked();
        t.controller.setDbMigrator(null);
        expect(t.controller.getDbMigrator()).toBeNull();
        expect((await t.controller.disable('123456')).ok).toBe(true);
        expect(t.controller.getState().status).toBe('off');
      });
    });
  });

  it('init reads bioAvailable even when no lock is set up yet', async () => {
    const t = setup();
    await t.controller.init();
    expect(t.controller.getState()).toMatchObject({ status: 'off', bioAvailable: true });
  });
});
