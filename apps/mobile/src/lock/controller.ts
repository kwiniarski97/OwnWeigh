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
};
export type AppStateSource = (onChange: (s: 'active' | 'background') => void) => () => void;

export type LockController = {
  getState(): LockState;
  subscribe(l: () => void): () => void;
  init(): Promise<void>;
  dispose(): void;
  isLocked(): boolean;
  getDataKey(): Uint8Array | null;
  /** How photo files are read and written right now (see createEncryptedPhotoFs). */
  photoMode(): PhotoKeyMode;
  /** The active account's migrator, or null when no account is active. */
  setPhotoMigrator(m: PhotoMigrator | null): void;
  lockNow(): void;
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
}): LockController {
  const { vault, appState, now } = deps;
  let state: LockState = {
    status: 'loading',
    bio: 'off',
    bioAvailable: false,
    autoLockMs: DEFAULT_AUTO_LOCK_MS,
  };
  let key: Uint8Array | null = null;
  let backgroundedAt: number | null = null;
  let appActive = true;
  let stopAppState: (() => void) | null = null;
  const listeners = new Set<() => void>();
  let migrator: PhotoMigrator | null = null;
  let resuming: Promise<void> | null = null;
  // True once disable has decrypted every photo and until the lock is off: a photo written in that window
  // must be plaintext, or it would be sealed with a key whose wrap is about to be deleted.
  let photosDecrypted = false;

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

  function lockNow() {
    dropKey();
    if (state.status === 'unlocked') set({ status: 'locked' });
  }

  function onAppState(s: 'active' | 'background') {
    appActive = s === 'active';
    if (state.status !== 'unlocked') return;
    if (s === 'background') {
      backgroundedAt = now();
      if (locksOnBackground(state.autoLockMs)) lockNow();
    } else if (backgroundedAt !== null) {
      const at = backgroundedAt;
      backgroundedAt = null;
      if (shouldLockOnReturn(at, now(), state.autoLockMs)) lockNow();
    }
  }

  function photoMode(): PhotoKeyMode {
    if (photosDecrypted || state.status === 'off') return { kind: 'off' };
    if (state.status === 'unlocked' && key) return { kind: 'key', key };
    return { kind: 'locked' };
  }

  /**
   * Finishes a migration that a crash or a failure left half done. Runs once per unlock (two unlocks at
   * once share one run); a failure keeps the flag, so the next unlock tries again.
   */
  function resumeMigration(): Promise<void> {
    if (resuming) return resuming;
    const k = key;
    if (!migrator || !k) return Promise.resolve();
    const run = (async () => {
      try {
        const pending = await vault.getMigration();
        const m = migrator;
        // the key may have been dropped (lock) or replaced while the flag was read
        if (!pending || !m || key !== k) return;
        if (pending === 'encrypting') m.encryptAll(k);
        else m.decryptAll(k);
        await vault.setMigration(null);
      } catch {
        // retried at the next unlock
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
    },
    lockNow,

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
      try {
        if (migrator) {
          // No key when the unlock was refused (app went to the background): the next unlock resumes.
          if (!key) throw new Error('no key');
          migrator.encryptAll(key);
        }
        await vault.setMigration(null);
      } catch {
        // The lock is on and reads accept mixed files; the flag stays and the next unlock resumes.
      }
      set(await refreshSettings());
    },

    async disable(pin) {
      // Verify the PIN, decrypt every photo, and only then delete the wrap: never the other way round.
      const r = await vault.unlockWithPin(pin);
      if (!r.ok) return r;
      try {
        await vault.setMigration('decrypting');
        // With no migrator no account is active, and sign-out already deleted every photo file.
        migrator?.decryptAll(r.key);
        photosDecrypted = true;
        await vault.setMigration(null);
        await vault.reset();
      } catch {
        // A reset that failed after it deleted the wrap has turned the lock off: going back to sealing
        // writes would seal photos with a key nothing can recover.
        const wrapGone = photosDecrypted && !(await vault.isEnabled().catch(() => true));
        if (!wrapGone) {
          photosDecrypted = false;
          r.key.fill(0);
          return { ok: false, reason: 'error', retryAfterMs: 0 };
        }
      }
      dropKey();
      r.key.fill(0);
      set({ status: 'off', bio: 'off' });
      photosDecrypted = false;
      return r;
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
      set({ status: 'off', bio: 'off' });
    },
  };
}
