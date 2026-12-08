import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../src/auth/token-store';
import { toBase64 } from '../src/lock/crypto';
import { createVault, type BiometricStore, type Vault } from '../src/lock/vault';

const kdf = { N: 16, r: 8, p: 1 };

function fakeBio(opts: { available?: boolean } = {}) {
  const s = {
    saved: null as string | null,
    available: opts.available ?? true,
    dead: false,
    cancel: false,
  };
  const store: BiometricStore = {
    available: async () => s.available,
    save: async (v) => void (s.saved = v),
    read: async () => {
      if (s.cancel) return { ok: false, reason: 'cancelled' };
      if (s.dead || s.saved === null) return { ok: false, reason: 'unavailable' };
      return { ok: true, value: s.saved };
    },
    remove: async () => void (s.saved = null),
  };
  return { s, store };
}

function setup() {
  const store = memoryStorage();
  const bio = fakeBio();
  const clock = { t: 1_000_000 };
  let c = 1;
  const randomBytes = (n: number) => Uint8Array.from({ length: n }, () => (c = (c * 31 + 7) % 251));
  const make = (): Vault =>
    createVault({ store, bio: bio.store, randomBytes, now: () => clock.t, kdf });
  return { store, bio, clock, make, vault: make() };
}

async function wrongTimes(v: Vault, n: number, pin = '000000') {
  for (let i = 0; i < n; i++) await v.unlockWithPin(pin);
}

describe('vault', () => {
  it('enable then unlockWithPin returns the same key', async () => {
    const { vault } = setup();
    const key = await vault.enable('123456');
    const r = await vault.unlockWithPin('123456');
    expect(r.ok && r.key).toEqual(key);
  });

  it('isEnabled is false before enable and after disable', async () => {
    const { vault } = setup();
    expect(await vault.isEnabled()).toBe(false);
    await vault.enable('123456');
    expect(await vault.isEnabled()).toBe(true);
    await vault.disable('123456');
    expect(await vault.isEnabled()).toBe(false);
  });

  it('five wrong PINs then the sixth attempt is locked_out with retryAfterMs 30000', async () => {
    const { vault } = setup();
    await vault.enable('123456');
    await wrongTimes(vault, 5);
    expect(await vault.unlockWithPin('000000')).toEqual({
      ok: false,
      reason: 'locked_out',
      retryAfterMs: 30_000,
    });
    expect(await vault.unlockWithPin('123456')).toEqual({
      ok: false,
      reason: 'locked_out',
      retryAfterMs: 30_000,
    });
  });

  it('after the delay the right PIN unlocks and resets the counter', async () => {
    const { vault, clock } = setup();
    await vault.enable('123456');
    await wrongTimes(vault, 5);
    clock.t += 30_001;
    expect((await vault.unlockWithPin('123456')).ok).toBe(true);
    await wrongTimes(vault, 4);
    const r = await vault.unlockWithPin('000000');
    expect(r).toMatchObject({ ok: false, reason: 'wrong_pin' });
  });

  it('the counter survives a new vault on the same storage', async () => {
    const { vault, make } = setup();
    await vault.enable('123456');
    await wrongTimes(vault, 5);
    expect(await make().unlockWithPin('123456')).toMatchObject({ ok: false, reason: 'locked_out' });
  });

  it('a clock set 10 hours back reports at most 1 hour', async () => {
    const { vault, clock } = setup();
    await vault.enable('123456');
    await wrongTimes(vault, 12);
    clock.t -= 10 * 3_600_000;
    expect(await vault.unlockWithPin('123456')).toEqual({
      ok: false,
      reason: 'locked_out',
      retryAfterMs: 3_600_000,
    });
  });

  it("invalid_pin for '12345', '1234567', 'abcdef' and does not count", async () => {
    const { vault } = setup();
    await vault.enable('123456');
    for (const bad of ['12345', '1234567', 'abcdef']) {
      expect(await vault.unlockWithPin(bad)).toEqual({
        ok: false,
        reason: 'invalid_pin',
        retryAfterMs: 0,
      });
    }
    await wrongTimes(vault, 4);
    expect((await vault.unlockWithPin('123456')).ok).toBe(true);
  });

  it('000123 does not unlock a vault enabled with 123000', async () => {
    const { vault } = setup();
    await vault.enable('123000');
    expect(await vault.unlockWithPin('000123')).toMatchObject({ ok: false, reason: 'wrong_pin' });
  });

  it('changePin keeps the data key; the old PIN stops working', async () => {
    const { vault } = setup();
    const key = await vault.enable('123456');
    const r = await vault.changePin('123456', '654321');
    expect(r.ok && r.key).toEqual(key);
    expect(await vault.unlockWithPin('123456')).toMatchObject({ ok: false, reason: 'wrong_pin' });
    const again = await vault.unlockWithPin('654321');
    expect(again.ok && again.key).toEqual(key);
  });

  it('disable needs the right PIN and clears config, attempts and the biometric copy', async () => {
    const { vault, store, bio } = setup();
    const key = await vault.enable('123456');
    await vault.enableBiometrics(key);
    await vault.unlockWithPin('000000');
    expect(await vault.disable('000000')).toMatchObject({ ok: false, reason: 'wrong_pin' });
    expect(await vault.isEnabled()).toBe(true);
    expect((await vault.disable('123456')).ok).toBe(true);
    expect(await store.getItem('ow.lock.config')).toBeNull();
    expect(await store.getItem('ow.lock.attempts')).toBeNull();
    expect(bio.s.saved).toBeNull();
  });

  it('reset clears everything without a PIN', async () => {
    const { vault, store, bio } = setup();
    const key = await vault.enable('123456');
    await vault.enableBiometrics(key);
    await vault.unlockWithPin('000000');
    await vault.reset();
    expect(await vault.isEnabled()).toBe(false);
    expect(await store.getItem('ow.lock.attempts')).toBeNull();
    expect(bio.s.saved).toBeNull();
  });

  it('enableBiometrics saves the key; unlockWithBiometrics returns it', async () => {
    const { vault, bio } = setup();
    const key = await vault.enable('123456');
    expect(await vault.bioState()).toBe('off');
    expect(await vault.enableBiometrics(key)).toBe(true);
    expect(bio.s.saved).toBe(toBase64(key));
    expect(await vault.bioState()).toBe('on');
    const r = await vault.unlockWithBiometrics();
    expect(r.ok && r.key).toEqual(key);
  });

  it('a dead biometric copy: unlockWithBiometrics is unavailable, bioState is broken, PIN still unlocks', async () => {
    const { vault, bio } = setup();
    const key = await vault.enable('123456');
    await vault.enableBiometrics(key);
    bio.s.dead = true;
    expect(await vault.unlockWithBiometrics()).toEqual({ ok: false, reason: 'unavailable' });
    expect(await vault.bioState()).toBe('broken');
    expect((await vault.unlockWithPin('123456')).ok).toBe(true);
  });

  it('a cancelled biometric prompt keeps bio on and never touches the counter', async () => {
    const { vault, bio } = setup();
    const key = await vault.enable('123456');
    await vault.enableBiometrics(key);
    bio.s.cancel = true;
    for (let i = 0; i < 8; i++)
      expect(await vault.unlockWithBiometrics()).toEqual({ ok: false, reason: 'cancelled' });
    expect(await vault.bioState()).toBe('on');
    expect((await vault.unlockWithPin('123456')).ok).toBe(true);
  });

  it('enableBiometrics returns false when biometrics are not available', async () => {
    const { vault, bio } = setup();
    const key = await vault.enable('123456');
    bio.s.available = false;
    expect(await vault.enableBiometrics(key)).toBe(false);
    expect(await vault.bioState()).toBe('off');
  });

  it('setAutoLockMs rejects values outside AUTO_LOCK_CHOICES_MS; the default is 30 s', async () => {
    const { vault } = setup();
    await vault.enable('123456');
    expect(await vault.getAutoLockMs()).toBe(30_000);
    await vault.setAutoLockMs(0);
    expect(await vault.getAutoLockMs()).toBe(0);
    await expect(vault.setAutoLockMs(12_345)).rejects.toThrow();
    expect(await vault.getAutoLockMs()).toBe(0);
  });

  it('after a clock set 10 hours back, the user is free again 1 hour of real time later', async () => {
    const { vault, clock } = setup();
    await vault.enable('123456');
    await wrongTimes(vault, 12);
    clock.t -= 10 * 3_600_000;
    expect(await vault.unlockWithPin('123456')).toMatchObject({ ok: false, reason: 'locked_out' });
    clock.t += 3_600_001;
    expect((await vault.unlockWithPin('123456')).ok).toBe(true);
  });

  it('PIN checks started together are each counted', async () => {
    const { vault } = setup();
    await vault.enable('123456');
    await Promise.all(Array.from({ length: 5 }, () => vault.unlockWithPin('000000')));
    expect(await vault.unlockWithPin('123456')).toMatchObject({ ok: false, reason: 'locked_out' });
  });

  it('a failing scrypt is an error, not a wrong PIN: it is never counted and never locks the user out', async () => {
    const { store, bio, clock, make, vault } = setup();
    await vault.enable('123456');
    const failing = createVault({
      store,
      bio: bio.store,
      randomBytes: (n) => new Uint8Array(n),
      now: () => clock.t,
      kdf,
      scrypt: async () => {
        throw new Error('out of memory');
      },
    });
    for (let i = 0; i < 8; i++) {
      expect(await failing.unlockWithPin('123456')).toMatchObject({ ok: false, reason: 'error' });
    }
    expect(await make().unlockWithPin('123456')).toMatchObject({ ok: true });
  });

  it('migration flag round-trips and reset clears it', async () => {
    const { vault, store, make } = setup();
    expect(await vault.getMigration()).toBeNull();
    await vault.setMigration('encrypting');
    expect(await make().getMigration()).toBe('encrypting');
    expect(await store.getItem('ow.lock.migration')).toBe('encrypting');
    await vault.setMigration('decrypting');
    expect(await vault.getMigration()).toBe('decrypting');
    await vault.setMigration(null);
    expect(await vault.getMigration()).toBeNull();
    expect(await store.getItem('ow.lock.migration')).toBeNull();
    await vault.setMigration('decrypting');
    await vault.reset();
    expect(await vault.getMigration()).toBeNull();
  });

  it('photos-sealed marker round-trips as ow.lock.photos = 1; reset and a new enable clear it', async () => {
    const { vault, store, make } = setup();
    expect(await vault.photosSealed()).toBe(false);
    await vault.markPhotosSealed();
    expect(await store.getItem('ow.lock.photos')).toBe('1');
    expect(await make().photosSealed()).toBe(true);
    await vault.reset();
    expect(await vault.photosSealed()).toBe(false);
    expect(await store.getItem('ow.lock.photos')).toBeNull();
    // a marker left by a reset that failed halfway never outlives the next enable
    await store.setItem('ow.lock.photos', '1');
    await vault.enable('123456');
    expect(await vault.photosSealed()).toBe(false);
    await store.setItem('ow.lock.photos', 'garbage');
    expect(await vault.photosSealed()).toBe(false);
  });

  it('an unknown stored migration value reads as null', async () => {
    const { vault, store } = setup();
    await store.setItem('ow.lock.migration', 'garbage');
    expect(await vault.getMigration()).toBeNull();
  });
});
