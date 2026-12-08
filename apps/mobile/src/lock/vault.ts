import type { KeyValueStorage } from '../auth/token-store';
import { AUTO_LOCK_CHOICES_MS, DEFAULT_AUTO_LOCK_MS } from './auto-lock';
import {
  DEFAULT_KDF,
  fromBase64,
  generateDataKey,
  toBase64,
  unwrapWithPin,
  type Scrypt,
  wrapWithPin,
  type KdfParams,
  type RandomBytes,
} from './crypto';
import { MAX_DELAY_MS, NO_ATTEMPTS, parseAttempts, recordFailure, retryAfterMs } from './lockout';

export type BiometricStore = {
  available(): Promise<boolean>;
  save(valueB64: string): Promise<void>;
  read(): Promise<{ ok: true; value: string } | { ok: false; reason: 'cancelled' | 'unavailable' }>;
  remove(): Promise<void>;
};

export type VaultDeps = {
  store: KeyValueStorage;
  bio: BiometricStore;
  randomBytes: RandomBytes;
  now: () => number;
  kdf?: KdfParams;
  scrypt?: Scrypt;
};

export type PinResult =
  | { ok: true; key: Uint8Array }
  | {
      ok: false;
      /**
       * 'photos' / 'database': disable only; the photos or the database could not all be decrypted, so the
       * lock stays on.
       */
      reason: 'wrong_pin' | 'locked_out' | 'invalid_pin' | 'error' | 'photos' | 'database';
      retryAfterMs: number;
    };
export type BioResult =
  { ok: true; key: Uint8Array } | { ok: false; reason: 'cancelled' | 'unavailable' };
export type BioState = 'off' | 'on' | 'broken';
/** A photo migration that was started and not finished (crash resume). */
export type Migration = 'encrypting' | 'decrypting';

export type Vault = {
  isEnabled(): Promise<boolean>;
  enable(pin: string): Promise<Uint8Array>;
  unlockWithPin(pin: string): Promise<PinResult>;
  unlockWithBiometrics(): Promise<BioResult>;
  changePin(oldPin: string, newPin: string): Promise<PinResult>;
  disable(pin: string): Promise<PinResult>;
  reset(): Promise<void>;
  bioState(): Promise<BioState>;
  bioAvailable(): Promise<boolean>;
  enableBiometrics(key: Uint8Array): Promise<boolean>;
  disableBiometrics(): Promise<void>;
  getAutoLockMs(): Promise<number>;
  setAutoLockMs(ms: number): Promise<void>;
  getMigration(): Promise<Migration | null>;
  setMigration(m: Migration | null): Promise<void>;
  /**
   * True once every photo was sealed under this lock (enable or resume finished encryptAll). A lock that
   * is on without it (turned on before photos were encrypted) still has to encrypt its photos.
   */
  photosSealed(): Promise<boolean>;
  markPhotosSealed(): Promise<void>;
};

const CONFIG_KEY = 'ow.lock.config';
const ATTEMPTS_KEY = 'ow.lock.attempts';
const MIGRATION_KEY = 'ow.lock.migration';
const PHOTOS_KEY = 'ow.lock.photos';
const PIN_PATTERN = /^\d{6}$/;

type Config = { v: 1; autoLockMs: number; pinWrap: string; bio: BioState };

function parseConfig(raw: string | null): Config | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as {
      v?: unknown;
      pinWrap?: unknown;
      autoLockMs?: unknown;
      bio?: unknown;
    } | null;
    if (c?.v === 1 && typeof c.pinWrap === 'string') {
      return {
        v: 1,
        pinWrap: c.pinWrap,
        autoLockMs:
          typeof c.autoLockMs === 'number' &&
          (AUTO_LOCK_CHOICES_MS as readonly number[]).includes(c.autoLockMs)
            ? c.autoLockMs
            : DEFAULT_AUTO_LOCK_MS,
        bio: c.bio === 'on' || c.bio === 'broken' ? c.bio : 'off',
      };
    }
  } catch {
    // fall through
  }
  return null;
}

export function createVault(deps: VaultDeps): Vault {
  const { store, bio, randomBytes, now } = deps;
  const kdf = deps.kdf ?? DEFAULT_KDF;
  const { scrypt } = deps;

  const readConfig = async () => parseConfig(await store.getItem(CONFIG_KEY));
  const writeConfig = (c: Config) => store.setItem(CONFIG_KEY, JSON.stringify(c));
  const readAttempts = async () => parseAttempts(await store.getItem(ATTEMPTS_KEY));

  // PIN checks run one at a time: a check reads the counter before it writes it back, so overlapping
  // checks would count as one failure.
  let queue: Promise<unknown> = Promise.resolve();
  function checkPin(pin: string): Promise<PinResult> {
    const run = queue.then(() => checkPinNow(pin));
    queue = run.catch(() => undefined);
    return run;
  }

  async function checkPinNow(pin: string): Promise<PinResult> {
    if (!PIN_PATTERN.test(pin)) return { ok: false, reason: 'invalid_pin', retryAfterMs: 0 };
    let attempts = await readAttempts();
    const wait = retryAfterMs(attempts, now());
    if (attempts.lockedUntil - now() > MAX_DELAY_MS) {
      // The clock was set back: bring the stored deadline within the cap so the delay really ends.
      attempts = { ...attempts, lockedUntil: now() + MAX_DELAY_MS };
      await store.setItem(ATTEMPTS_KEY, JSON.stringify(attempts));
    }
    if (wait > 0) return { ok: false, reason: 'locked_out', retryAfterMs: wait };
    const config = await readConfig();
    let key: Uint8Array | null = null;
    try {
      key = config ? await unwrapWithPin(config.pinWrap, pin, scrypt) : null;
    } catch {
      // The key derivation itself failed (for example out of memory): not a wrong PIN, so it is not counted.
      return { ok: false, reason: 'error', retryAfterMs: 0 };
    }
    if (!key) {
      const next = recordFailure(attempts, now());
      await store.setItem(ATTEMPTS_KEY, JSON.stringify(next));
      return { ok: false, reason: 'wrong_pin', retryAfterMs: retryAfterMs(next, now()) };
    }
    if (attempts !== NO_ATTEMPTS) await store.deleteItem(ATTEMPTS_KEY);
    return { ok: true, key };
  }

  async function clearAll() {
    await store.deleteItem(CONFIG_KEY);
    await store.deleteItem(ATTEMPTS_KEY);
    await store.deleteItem(MIGRATION_KEY);
    await store.deleteItem(PHOTOS_KEY);
    await bio.remove();
  }

  return {
    async isEnabled() {
      return (await readConfig()) !== null;
    },

    async enable(pin) {
      if (!PIN_PATTERN.test(pin)) throw new Error('invalid_pin');
      const key = generateDataKey(randomBytes);
      const pinWrap = await wrapWithPin(key, pin, randomBytes, kdf, scrypt);
      await bio.remove();
      await store.deleteItem(ATTEMPTS_KEY);
      // a marker left by a reset that failed halfway must not vouch for photos sealed under the new key
      await store.deleteItem(PHOTOS_KEY);
      await writeConfig({ v: 1, autoLockMs: DEFAULT_AUTO_LOCK_MS, pinWrap, bio: 'off' });
      return key;
    },

    unlockWithPin: checkPin,

    async unlockWithBiometrics() {
      const config = await readConfig();
      if (!config || config.bio === 'off') return { ok: false, reason: 'unavailable' };
      const r = await bio.read();
      if (r.ok) return { ok: true, key: fromBase64(r.value) };
      if (r.reason === 'unavailable') await writeConfig({ ...config, bio: 'broken' });
      return { ok: false, reason: r.reason };
    },

    async changePin(oldPin, newPin) {
      if (!PIN_PATTERN.test(newPin)) return { ok: false, reason: 'invalid_pin', retryAfterMs: 0 };
      const r = await checkPin(oldPin);
      if (!r.ok) return r;
      const config = await readConfig();
      if (!config) return { ok: false, reason: 'wrong_pin', retryAfterMs: 0 };
      const pinWrap = await wrapWithPin(r.key, newPin, randomBytes, kdf, scrypt);
      await writeConfig({ ...config, pinWrap });
      return r;
    },

    async disable(pin) {
      const r = await checkPin(pin);
      if (r.ok) await clearAll();
      return r;
    },

    reset: clearAll,

    async bioState() {
      return (await readConfig())?.bio ?? 'off';
    },

    bioAvailable: () => bio.available(),

    async enableBiometrics(key) {
      const config = await readConfig();
      if (!config || !(await bio.available())) return false;
      try {
        await bio.save(toBase64(key));
      } catch {
        return false;
      }
      await writeConfig({ ...config, bio: 'on' });
      return true;
    },

    async disableBiometrics() {
      await bio.remove();
      const config = await readConfig();
      if (config) await writeConfig({ ...config, bio: 'off' });
    },

    async getAutoLockMs() {
      return (await readConfig())?.autoLockMs ?? DEFAULT_AUTO_LOCK_MS;
    },

    async setAutoLockMs(ms) {
      if (!(AUTO_LOCK_CHOICES_MS as readonly number[]).includes(ms))
        throw new Error('invalid_auto_lock');
      const config = await readConfig();
      if (config) await writeConfig({ ...config, autoLockMs: ms });
    },

    async getMigration() {
      const m = await store.getItem(MIGRATION_KEY);
      return m === 'encrypting' || m === 'decrypting' ? m : null;
    },

    async setMigration(m) {
      if (m === null) await store.deleteItem(MIGRATION_KEY);
      else await store.setItem(MIGRATION_KEY, m);
    },

    async photosSealed() {
      return (await store.getItem(PHOTOS_KEY)) === '1';
    },

    async markPhotosSealed() {
      await store.setItem(PHOTOS_KEY, '1');
    },
  };
}
