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
  const make = () => createLockController({ vault, appState, now: () => clock.t });
  return {
    vault,
    bioSaved,
    clock,
    send,
    make,
    controller: make(),
    hasListener: () => listener !== null,
  };
}

async function unlocked() {
  const t = setup();
  await t.vault.enable('123456');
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

  it('init reads bioAvailable even when no lock is set up yet', async () => {
    const t = setup();
    await t.controller.init();
    expect(t.controller.getState()).toMatchObject({ status: 'off', bioAvailable: true });
  });
});
