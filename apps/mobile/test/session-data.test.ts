import { describe, expect, it } from 'vitest';
import { linkAccountData, type DataPart } from '../src/auth/account-data-link';
import type { DbMigrator, LockState } from '../src/lock/controller';
import type { PhotoKeyMode } from '../src/features/photos/encrypted-photo-fs';

const KEY = new Uint8Array(32).fill(9);

function fakeLock(status: LockState['status']) {
  const listeners = new Set<() => void>();
  const s = { status, migrator: null as DbMigrator | null };
  const lock = {
    getState: () => ({ status: s.status }) as LockState,
    dbMode: (): PhotoKeyMode =>
      s.status === 'off'
        ? { kind: 'off' }
        : s.status === 'unlocked'
          ? { kind: 'key', key: KEY }
          : { kind: 'locked' },
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    setDbMigrator: (m: DbMigrator | null) => void (s.migrator = m),
    getDbMigrator: () => s.migrator,
  };
  const setStatus = (st: LockState['status']) => {
    s.status = st;
    for (const l of [...listeners]) l();
  };
  return { lock, s, setStatus, listeners };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(status: LockState['status'], settled = true) {
  const log: string[] = [];
  const parts: (DataPart & { id: number })[] = [];
  let n = 0;
  const l = fakeLock(status);
  const changes: (DataPart | null)[] = [];
  const opened: (Uint8Array | null)[] = [];
  const link = linkAccountData<DataPart & { id: number }>({
    lock: l.lock,
    open: (k) => {
      opened.push(k ? k.slice() : null);
      const id = ++n;
      log.push(`open${id}:${k ? 'key' : 'plain'}`);
      let started = false;
      const part = {
        id,
        engine: { dispose: () => void log.push(`dispose${id}`) },
        startTriggers: () => {
          if (started) return;
          started = true;
          log.push(`triggers${id}`);
        },
        stopTriggers: () => void log.push(`stop${id}`),
        triggersStarted: () => started,
      };
      parts.push(part);
      return part;
    },
    closeDb: () => void log.push('closeDb'),
    seal: () => void log.push('sealAll'),
    unseal: () => void log.push('unsealAll'),
    onChange: (d) => void changes.push(d),
    checksSettled: settled,
  });
  return { ...l, log, link, changes, parts, opened };
}

describe('account data link', () => {
  it('the data opens when the lock becomes unlocked and closes when it locks', async () => {
    const t = setup('locked');
    await flush();
    expect(t.link.current()).toBeNull();
    t.setStatus('unlocked');
    await flush();
    expect(t.link.current()?.id).toBe(1);
    expect(t.log).toContain('open1:key');
    t.setStatus('locked');
    await flush();
    expect(t.link.current()).toBeNull();
    expect(t.changes.at(-1)).toBeNull();
  });

  it('closing disposes the engine and stops the triggers before the db is closed', async () => {
    const t = setup('off');
    await flush();
    t.setStatus('locked');
    await flush();
    expect(t.log).toEqual(['open1:plain', 'triggers1', 'stop1', 'dispose1', 'closeDb']);
  });

  it('a status still loading opens nothing', async () => {
    const t = setup('loading');
    await flush();
    expect(t.log).toEqual([]);
    t.setStatus('off');
    await flush();
    expect(t.log).toEqual(['open1:plain', 'triggers1']);
  });

  it('cold-start checks settled before the unlock: triggers start when the data opens', async () => {
    const t = setup('locked', false);
    t.link.markChecksSettled();
    await flush();
    expect(t.log).toEqual([]);
    t.setStatus('unlocked');
    await flush();
    expect(t.log).toEqual(['open1:key', 'triggers1']);
  });

  it('checks settling while the data is open start its triggers then', async () => {
    const t = setup('off', false);
    await flush();
    expect(t.log).toEqual(['open1:plain']);
    t.link.markChecksSettled();
    expect(t.log).toEqual(['open1:plain', 'triggers1']);
  });

  it('an unlock after a lock starts the new triggers once (they sync on start)', async () => {
    const t = setup('unlocked');
    await flush();
    t.setStatus('locked');
    await flush();
    t.setStatus('unlocked');
    t.setStatus('unlocked');
    await flush();
    expect(t.log.filter((e) => e.startsWith('triggers'))).toEqual(['triggers1', 'triggers2']);
  });

  it('the db migrator seals through the holder: closes first and stays closed', async () => {
    const t = setup('off');
    await flush();
    await t.s.migrator?.seal(KEY);
    expect(t.log).toEqual(['open1:plain', 'triggers1', 'stop1', 'dispose1', 'closeDb', 'sealAll']);
    expect(t.link.current()).toBeNull();
    await t.s.migrator?.unseal(KEY);
    expect(t.log.at(-1)).toBe('unsealAll');
  });

  it('the key a queued open gets survives the lock wiping its own key', async () => {
    const t = setup('locked');
    const keys: string[] = [];
    t.s.status = 'unlocked';
    const mode = t.lock.dbMode();
    t.lock.dbMode = () => mode;
    for (const l of [...t.listeners]) l();
    if (mode.kind === 'key') mode.key.fill(0);
    await flush();
    keys.push(...t.opened.map((k) => (k ? Buffer.from(k).toString('hex') : 'null')));
    expect(keys).toEqual([Buffer.from(new Uint8Array(32).fill(9)).toString('hex')]);
  });

  it('ready resolves with the data once it is open, and null while locked', async () => {
    const t = setup('off');
    expect((await t.link.ready())?.id).toBe(1);
    t.setStatus('locked');
    expect(await t.link.ready()).toBeNull();
  });

  it('release unregisters the migrator and stops reacting to the lock', async () => {
    const t = setup('off');
    await flush();
    t.link.release();
    expect(t.s.migrator).toBeNull();
    expect(t.listeners.size).toBe(0);
    await t.link.close();
    t.setStatus('unlocked');
    await flush();
    expect(t.log).toEqual(['open1:plain', 'triggers1', 'stop1', 'dispose1', 'closeDb']);
  });

  it('a late release leaves a newer migrator in place', async () => {
    const t = setup('off');
    await flush();
    const other = { seal: async () => undefined, unseal: async () => undefined };
    t.lock.setDbMigrator(other);
    t.link.release();
    expect(t.s.migrator).toBe(other);
  });
});
