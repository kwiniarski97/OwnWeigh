import { describe, expect, it } from 'vitest';
import { createAccountDataHolder, type KeyMode } from '../src/auth/account-data';

const KEY = new Uint8Array(32).fill(3);
const OFF: KeyMode = { kind: 'off' };
const LOCKED: KeyMode = { kind: 'locked' };
const KEYED: KeyMode = { kind: 'key', key: KEY };

type Data = { id: number; keyed: boolean };

function setup(opts: { openThrows?: () => boolean; slow?: Promise<void> } = {}) {
  const log: string[] = [];
  const changes: (Data | null)[] = [];
  let next = 1;
  const holder = createAccountDataHolder<Data>({
    open: (k) => {
      if (opts.openThrows?.()) {
        log.push('open-fail');
        throw new Error('boom');
      }
      const d = { id: next++, keyed: k !== null };
      log.push(`open:${d.keyed ? 'key' : 'plain'}`);
      return d;
    },
    close: (d) => {
      log.push(`close:${d.id}`);
    },
    seal: async () => {
      log.push('seal-start');
      await opts.slow;
      log.push('seal-end');
    },
    unseal: () => {
      log.push('unseal');
    },
    onChange: (d) => {
      changes.push(d);
    },
  });
  return { holder, log, changes };
}

describe('account data holder', () => {
  it('locked closes and calls onChange(null)', async () => {
    const { holder, log, changes } = setup();
    await holder.reconcile(KEYED);
    await holder.reconcile(LOCKED);
    expect(log).toEqual(['open:key', 'close:1']);
    expect(changes).toEqual([{ id: 1, keyed: true }, null]);
    expect(holder.current()).toBeNull();
  });

  it('off then key closes the plain data before opening keyed', async () => {
    const { holder, log } = setup();
    await holder.reconcile(OFF);
    await holder.reconcile(KEYED);
    expect(log).toEqual(['open:plain', 'close:1', 'open:key']);
    expect(holder.current()).toEqual({ id: 2, keyed: true });
  });

  it('the same mode twice opens once', async () => {
    const { holder, log } = setup();
    await holder.reconcile(KEYED);
    await holder.reconcile({ kind: 'key', key: KEY });
    expect(log).toEqual(['open:key']);
  });

  it('migrate closes first and stays closed until reconcile', async () => {
    const { holder, log, changes } = setup();
    await holder.reconcile(OFF);
    await holder.migrate('seal', KEY);
    expect(holder.current()).toBeNull();
    expect(changes.at(-1)).toBeNull();
    await holder.reconcile(KEYED);
    expect(log).toEqual(['open:plain', 'close:1', 'seal-start', 'seal-end', 'open:key']);
  });

  it('migrate rethrows the failure and stays closed', async () => {
    const holder = createAccountDataHolder<Data>({
      open: () => ({ id: 1, keyed: false }),
      close: () => undefined,
      seal: () => undefined,
      unseal: () => {
        throw new Error('disk full');
      },
      onChange: () => undefined,
    });
    await holder.reconcile(KEYED);
    await expect(holder.migrate('unseal', KEY)).rejects.toThrow('disk full');
    expect(holder.current()).toBeNull();
  });

  it('calls are serialised: a reconcile during a slow migrate runs after it', async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const { holder, log } = setup({ slow });
    await holder.reconcile(OFF);
    const m = holder.migrate('seal', KEY);
    const r = holder.reconcile(KEYED);
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['open:plain', 'close:1', 'seal-start']);
    release();
    await Promise.all([m, r]);
    expect(log).toEqual(['open:plain', 'close:1', 'seal-start', 'seal-end', 'open:key']);
  });

  it('open throwing leaves current() null and a later reconcile retries', async () => {
    let fail = true;
    const { holder, log, changes } = setup({ openThrows: () => fail });
    await expect(holder.reconcile(KEYED)).resolves.toBeUndefined();
    expect(holder.current()).toBeNull();
    expect(changes).toEqual([null]);
    fail = false;
    await holder.reconcile(KEYED);
    expect(log).toEqual(['open-fail', 'open:key']);
    expect(holder.current()).toEqual({ id: 1, keyed: true });
  });

  it('close during an open finishes closed', async () => {
    const { holder, log } = setup();
    const r = holder.reconcile(OFF);
    const c = holder.close();
    await Promise.all([r, c]);
    expect(log).toEqual(['open:plain', 'close:1']);
    expect(holder.current()).toBeNull();
  });

  it('a close that throws still leaves the holder closed', async () => {
    const changes: (Data | null)[] = [];
    const holder = createAccountDataHolder<Data>({
      open: () => ({ id: 1, keyed: false }),
      close: () => {
        throw new Error('already closed');
      },
      seal: () => undefined,
      unseal: () => undefined,
      onChange: (d) => changes.push(d),
    });
    await holder.reconcile(OFF);
    await holder.reconcile(LOCKED);
    expect(holder.current()).toBeNull();
    expect(changes.at(-1)).toBeNull();
  });
});
