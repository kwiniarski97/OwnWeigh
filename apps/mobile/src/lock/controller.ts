import type { PhotoKeyMode } from '../features/photos/encrypted-photo-fs';
import type { PhotoMigrator } from '../features/photos/photo-migration';
import { locksOnBackground, shouldLockOnReturn, DEFAULT_AUTO_LOCK_MS } from './auto-lock';
import type { BioResult, BioState, PinResult, Vault } from './vault';

export type LockStatus = 'loading' | 'off' | 'locked' | 'unlocked';
export type LockState = {
  status: LockStatus;
  bio: BioState;
  bioAvailable: boolean;
  autoLockMs: number;
  /**
   * Bumped after every purge of the decrypted temp files. A displayed view file may be gone then, so
   * whatever shows one resolves its uri again when this changes.
   */
  viewsEpoch: number;
  /** Photos being encrypted or decrypted right now (enable, disable, crash resume); null otherwise. */
  progress: MigrationState | null;
};
export type MigrationState = { kind: 'encrypt' | 'decrypt'; done: number; total: number };
/** Seals or unseals every account database on the phone (closing the open one first). */
export type DbMigrator = {
  seal(key: Uint8Array): Promise<void>;
  unseal(key: Uint8Array): Promise<void>;
};
export type AppStateSource = (onChange: (s: 'active' | 'background') => void) => () => void;

export type LockController = {
  getState(this: void): LockState;
  subscribe(this: void, l: () => void): () => void;
  init(): Promise<void>;
  dispose(this: void): void;
  isLocked(): boolean;
  getDataKey(): Uint8Array | null;
  /** How photo files are read and written right now (see createEncryptedPhotoFs). */
  photoMode(): PhotoKeyMode;
  /** The active account's migrator, or null when no account is active. */
  setPhotoMigrator(m: PhotoMigrator | null): void;
  getPhotoMigrator(): PhotoMigrator | null;
  /**
   * How the database is opened right now: plain, with the key, or closed. Closed while an enable or a
   * disable runs, so nothing reopens a file the migration is converting; listeners hear when it ends.
   */
  dbMode(): PhotoKeyMode;
  /** The session's database migrator, or null when no account is active. */
  setDbMigrator(m: DbMigrator | null): void;
  getDbMigrator(): DbMigrator | null;
  lockNow(): void;
  /**
   * Keeps an in-app external activity (camera, gallery picker, share sheet) from counting as leaving the
   * app: while any hold is active, going to the background neither locks nor purges. When the last hold
   * ends with the app still in the background, that moment counts as going to the background.
   */
  holdWhile<T>(this: void, p: Promise<T>): Promise<T>;
  unlockWithPin(pin: string): Promise<PinResult>;
  unlockWithBiometrics(): Promise<BioResult>;
  enable(pin: string): Promise<void>;
  disable(pin: string): Promise<PinResult>;
  changePin(oldPin: string, newPin: string): Promise<PinResult>;
  enableBiometrics(): Promise<boolean>;
  disableBiometrics(): Promise<void>;
  setAutoLockMs(ms: number): Promise<void>;
  reset(): Promise<void>;
};

export function createLockController(deps: {
  vault: Vault;
  appState: AppStateSource;
  now: () => number;
  /** Deletes every decrypted temp file (photo views, export files). Called synchronously. */
  purgeTemps: () => void;
}): LockController {
  const { vault, appState, now, purgeTemps } = deps;
  let state: LockState = {
    status: 'loading',
    bio: 'off',
    bioAvailable: false,
    autoLockMs: DEFAULT_AUTO_LOCK_MS,
    viewsEpoch: 0,
    progress: null,
  };
  let key: Uint8Array | null = null;
  let backgroundedAt: number | null = null;
  let appActive = true;
  let stopAppState: (() => void) | null = null;
  const listeners = new Set<() => void>();
  let migrator: PhotoMigrator | null = null;
  let dbMigrator: DbMigrator | null = null;
  // One migration at a time: a resume in flight, or an enable/disable (which waits for the resume first).
  let resuming: Promise<void> | null = null;
  let switching = false;
  // True once disable has decrypted every photo, until the next lock or unlock or until the lock is off,
  // whatever fails in between: a photo written then must be plaintext, or it could be sealed with a key
  // whose wrap is about to be (or already was) deleted.
  let photosDecrypted = false;
  // True while disable's decrypt runs: new photos are written plain, so none is left sealed behind it.
  let photosDecrypting = false;
  // In-app external activities in flight (see holdWhile).
  let holds = 0;
  // A background purge happened while unlocked: views are re-resolved on return, not while away.
  let purgedWhileAway = false;

  function set(patch: Partial<LockState>) {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l();
  }

  function dropKey() {
    key?.fill(0);
    key = null;
  }

  async function refreshSettings(): Promise<Partial<LockState>> {
    const [bio, bioAvailable, autoLockMs] = await Promise.all([
      vault.bioState(),
      vault.bioAvailable(),
      vault.getAutoLockMs(),
    ]);
    return { bio, bioAvailable, autoLockMs };
  }

  /** A progress callback for the migrator; nothing shows when there is nothing to convert. */
  function progressOf(kind: MigrationState['kind']) {
    return (done: number, total: number) =>
      set({ progress: total > 0 ? { kind, done, total } : null });
  }

  /** A failing purge must not break the lock; the next lock, background or start retries. */
  function purge() {
    try {
      purgeTemps();
    } catch (e) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('decrypted temp purge failed', e);
    }
  }

  /** Purges, then publishes `patch` with a new views epoch. */
  function purgeAndSet(patch: Partial<LockState>) {
    purge();
    purgedWhileAway = false;
    set({ ...patch, viewsEpoch: state.viewsEpoch + 1 });
  }

  function lockNow() {
    dropKey();
    if (!switching) photosDecrypted = false; // a disable in flight keeps it until it ends
    purgeAndSet(state.status === 'unlocked' ? { status: 'locked' } : {});
  }

  /** The app left the foreground (or the last hold ended while it was away) while unlocked. */
  function wentToBackground() {
    backgroundedAt = now();
    if (locksOnBackground(state.autoLockMs)) {
      lockNow();
      return;
    }
    // The delay is checked only on return; the decrypted files must not wait for it. The epoch is bumped
    // on return: a re-resolve now would write the view files again.
    purge();
    purgedWhileAway = true;
  }

  function onAppState(s: 'active' | 'background') {
    appActive = s === 'active';
    if (state.status !== 'unlocked') return;
    if (s === 'background') {
      if (holds === 0) wentToBackground();
      return;
    }
    if (backgroundedAt !== null) {
      const at = backgroundedAt;
      backgroundedAt = null;
      if (shouldLockOnReturn(at, now(), state.autoLockMs)) {
        lockNow();
        return;
      }
    }
    if (purgedWhileAway) {
      purgedWhileAway = false;
      set({ viewsEpoch: state.viewsEpoch + 1 });
    }
  }

  function holdWhile<T>(p: Promise<T>): Promise<T> {
    holds++;
    return p.finally(() => {
      holds--;
      if (holds === 0 && !appActive && state.status === 'unlocked') wentToBackground();
    });
  }

  function photoMode(): PhotoKeyMode {
    if (photosDecrypted || photosDecrypting || state.status === 'off') return { kind: 'off' };
    if (state.status === 'unlocked' && key) return { kind: 'key', key };
    return { kind: 'locked' };
  }

  function dbMode(): PhotoKeyMode {
    if (switching) return { kind: 'locked' };
    if (state.status === 'off') return { kind: 'off' };
    if (state.status === 'unlocked' && key) return { kind: 'key', key };
    return { kind: 'locked' };
  }

  /** Ends an enable or a disable; listeners reconcile the database with the mode it leaves. */
  function endSwitch() {
    switching = false;
    set({ progress: null });
  }

  const canResume = () =>
    !switching &&
    !photosDecrypted &&
    migrator !== null &&
    state.status === 'unlocked' &&
    key !== null;

  /**
   * Finishes a migration that a crash or a failure left half done. Runs after an unlock (and when a
   * migrator arrives while unlocked); concurrent callers share one run, and never while an enable or
   * disable is in flight. Either flag means "seal": we are unlocked, so the wrap exists and the lock is
   * on, and an unfinished disable is retried by the user. A lock with no photos-sealed marker counts as
   * 'encrypting' too. A failure keeps the flag (and leaves the marker unset) for the next unlock.
   */
  function resumeMigration(): Promise<void> {
    if (resuming) return resuming;
    if (!canResume()) return Promise.resolve();
    const run = (async () => {
      try {
        // No flag but no marker either: the lock was turned on before photos were encrypted.
        const pending = (await vault.getMigration()) !== null || !(await vault.photosSealed());
        // re-checked after the await: a lock, a disable or an enable may have started meanwhile
        const m = migrator;
        if (!pending || !canResume() || !m || !key) return;
        // A copy: a lock landing while the photos convert wipes the controller's key. Sealing while
        // locked is fine, the wrap exists.
        const k = key.slice();
        try {
          await m.encryptAll(k, progressOf('encrypt'));
        } finally {
          k.fill(0);
        }
        await vault.markPhotosSealed();
        await vault.setMigration(null);
      } catch {
        // retried at the next unlock
      } finally {
        set({ progress: null });
      }
    })();
    // .finally callbacks always run later, so this clears after the assignment, never before it
    resuming = run.finally(() => {
      resuming = null;
    });
    return resuming;
  }

  function unlockWith(k: Uint8Array) {
    dropKey();
    // The wrap still exists (it just unlocked), so sealing is safe again; but not while a disable that
    // already decrypted may be deleting the wrap.
    if (!switching) photosDecrypted = false;
    // The check can finish after the user left the app; the background event was ignored while locked.
    if (!appActive && locksOnBackground(state.autoLockMs)) {
      k.fill(0);
      return;
    }
    key = k;
    backgroundedAt = appActive ? null : now();
    set({ status: 'unlocked' });
  }

  return {
    getState: () => state,
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    async init() {
      const enabled = await vault.isEnabled();
      const settings = await refreshSettings();
      stopAppState ??= appState(onAppState);
      set({ ...settings, status: enabled ? 'locked' : 'off' });
    },
    dispose() {
      stopAppState?.();
      stopAppState = null;
      dropKey();
    },
    isLocked: () => state.status === 'loading' || state.status === 'locked',
    getDataKey: () => key,
    photoMode,
    setPhotoMigrator(m) {
      migrator = m;
      // Accounts activate after the unlock: pick up a pending migration now, not at the next unlock.
      if (m) void resumeMigration();
    },
    getPhotoMigrator: () => migrator,
    dbMode,
    setDbMigrator(m) {
      dbMigrator = m;
    },
    getDbMigrator: () => dbMigrator,
    lockNow,
    holdWhile,

    async unlockWithPin(pin) {
      const r = await vault.unlockWithPin(pin);
      if (r.ok) {
        unlockWith(r.key);
        await resumeMigration();
      }
      return r;
    },

    async unlockWithBiometrics() {
      const r = await vault.unlockWithBiometrics();
      if (r.ok) {
        unlockWith(r.key);
        await resumeMigration();
      } else if (r.reason === 'unavailable') set({ bio: await vault.bioState() });
      return r;
    },

    async enable(pin) {
      switching = true;
      try {
        if (resuming) await resuming;
        // The flag goes first, so a crash right after the wrap is saved still encrypts at the next unlock.
        await vault.setMigration('encrypting');
        let k: Uint8Array;
        try {
          k = await vault.enable(pin);
        } catch (e) {
          await vault.setMigration(null).catch(() => undefined);
          throw e;
        }
        unlockWith(k);
        // Refused (the app went to the background under "immediately"): the wrap exists, so the lock is on.
        if (!key) set({ status: 'locked' });
        const m = migrator;
        // A copy: a lock landing during the awaits below wipes the controller's key.
        const sealWith = key ? key.slice() : null;
        try {
          if (!m)
            await vault.setMigration(null); // no account active: no photo files to seal
          else if (sealWith) {
            await m.encryptAll(sealWith, progressOf('encrypt'));
            await vault.markPhotosSealed();
            await vault.setMigration(null);
          }
          // else: the unlock was refused (app went to the background); the flag stays and the next unlock seals
        } catch {
          // The lock is on and reads accept mixed files; the flag stays and the next unlock resumes.
        }
        try {
          // After the photos; a failure leaves the plain file, which the next keyed open seals.
          if (sealWith) await dbMigrator?.seal(sealWith);
        } catch {
          // retried at the next keyed open
        } finally {
          sealWith?.fill(0);
        }
      } finally {
        endSwitch();
      }
      set(await refreshSettings());
    },

    async disable(pin) {
      switching = true;
      try {
        if (resuming) await resuming;
        // Verify the PIN, decrypt every photo, and only then delete the wrap: never the other way round.
        const r = await vault.unlockWithPin(pin);
        if (!r.ok) return r;
        let dbFailed = false;
        try {
          await vault.setMigration('decrypting');
          // With no migrator no account is active, and sign-out already deleted every photo file.
          photosDecrypting = true;
          try {
            await migrator?.decryptAll(r.key, progressOf('decrypt'));
          } finally {
            photosDecrypting = false;
          }
          photosDecrypted = true;
          // The sealed files are kept until the plain ones are opened with the lock off, so a failure
          // anywhere from here on needs no re-encrypt of the database.
          try {
            await dbMigrator?.unseal(r.key);
          } catch (e) {
            dbFailed = true;
            throw e;
          }
          // reset also clears the flag; if it fails with the wrap intact, the flag stays 'decrypting'
          await vault.reset();
        } catch {
          // A reset that failed after it deleted the wrap has turned the lock off. photosDecrypted stays
          // set either way, so the fs seals nothing new before the next lock or unlock.
          const enabled = await vault.isEnabled().then(
            (e) => e,
            () => null,
          );
          const wrapGone = photosDecrypted && enabled === false;
          if (!wrapGone) {
            // Seal again what was decrypted, but only with the wrap known to exist: before the decrypt
            // finished reset never ran, after it only isEnabled can tell. Best effort: on failure the
            // 'decrypting' flag stays and the next unlock re-encrypts.
            const wrapIntact = enabled === true || (enabled === null && !photosDecrypted);
            if (wrapIntact) {
              try {
                await migrator?.encryptAll(r.key, progressOf('encrypt'));
              } catch {
                // retried at the next unlock
              }
            }
            r.key.fill(0);
            return { ok: false, reason: dbFailed ? 'database' : 'photos', retryAfterMs: 0 };
          }
        }
        dropKey();
        r.key.fill(0);
        // The config holding the auto-lock choice is gone; a stale "immediately" must not refuse the next enable.
        purgeAndSet({ status: 'off', bio: 'off', autoLockMs: DEFAULT_AUTO_LOCK_MS });
        photosDecrypted = false;
        return r;
      } finally {
        endSwitch();
      }
    },

    async changePin(oldPin, newPin) {
      const r = await vault.changePin(oldPin, newPin);
      if (r.ok) r.key.fill(0);
      return r;
    },

    async enableBiometrics() {
      if (!key) return false;
      const ok = await vault.enableBiometrics(key);
      set({ bio: await vault.bioState() });
      return ok;
    },

    async disableBiometrics() {
      await vault.disableBiometrics();
      set({ bio: 'off' });
    },

    async setAutoLockMs(ms) {
      await vault.setAutoLockMs(ms);
      set({ autoLockMs: ms });
    },

    async reset() {
      await vault.reset();
      dropKey();
      purgeAndSet({ status: 'off', bio: 'off', autoLockMs: DEFAULT_AUTO_LOCK_MS });
    },
  };
}
