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
    lockNow,

    async unlockWithPin(pin) {
      const r = await vault.unlockWithPin(pin);
      if (r.ok) unlockWith(r.key);
      return r;
    },

    async unlockWithBiometrics() {
      const r = await vault.unlockWithBiometrics();
      if (r.ok) unlockWith(r.key);
      else if (r.reason === 'unavailable') set({ bio: await vault.bioState() });
      return r;
    },

    async enable(pin) {
      const k = await vault.enable(pin);
      unlockWith(k);
      set(await refreshSettings());
    },

    async disable(pin) {
      const r = await vault.disable(pin);
      if (r.ok) {
        dropKey();
        r.key.fill(0);
        set({ status: 'off', bio: 'off' });
      }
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
