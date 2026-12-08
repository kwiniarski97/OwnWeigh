import { beforeEach, describe, expect, it } from 'vitest';
import {
  DbCheckError,
  DbMigrationError,
  dbNames,
  prepareOpen,
  sealDbFiles,
  unsealDbFiles,
  type DbFileOps,
} from '../src/db/db-files';

const ACC = '0123456789abcdef';
const N = dbNames(ACC);
const KEY = new Uint8Array(32).fill(7);
const KEY_HEX = Buffer.from(KEY).toString('hex');

type Entry = { key: string | null; userVersion: number; counts: Record<string, number> };

function fakeOps() {
  const files = new Map<string, Entry>();
  const fail: { export?: Error; check?: string; rename?: boolean; skewCopy?: boolean } = {};
  const hex = (k: Uint8Array | null) => (k ? Buffer.from(k).toString('hex') : null);
  const ops: DbFileOps = {
    exists: (n) => files.has(n),
    remove: (n) => {
      files.delete(n);
    },
    rename: (from, to) => {
      if (fail.rename) throw new Error('rename failed');
      const e = files.get(from);
      if (!e) throw new Error('no source');
      files.delete(from);
      files.set(to, e);
    },
    exportTo: (from, fromKey, to, toKey) => {
      if (fail.export) throw fail.export;
      const e = files.get(from);
      if (!e || e.key !== hex(fromKey)) throw new Error('cannot open source');
      const counts = { ...e.counts };
      if (fail.skewCopy) counts.weights = (counts.weights ?? 0) - 1;
      files.set(to, { key: hex(toKey), userVersion: e.userVersion, counts });
    },
    check: (n, key) => {
      const e = files.get(n);
      if (!e || e.key !== hex(key) || fail.check === n) throw new DbCheckError('check failed');
      return { userVersion: e.userVersion, counts: { ...e.counts } };
    },
    listAccountKeys: () => [ACC],
  };
  return { files, fail, ops };
}

const plainEntry = (): Entry => ({ key: null, userVersion: 3, counts: { weights: 10, photos: 2 } });
const sealedEntry = (): Entry => ({
  key: KEY_HEX,
  userVersion: 3,
  counts: { weights: 10, photos: 2 },
});

let f: ReturnType<typeof fakeOps>;
beforeEach(() => {
  f = fakeOps();
});

describe('dbNames', () => {
  it('names the plain, sealed and temporary files', () => {
    expect(N).toEqual({
      plain: `ow_${ACC}.db`,
      sealed: `ow_${ACC}.sdb`,
      plainTmp: `ow_${ACC}.db.tmp`,
      sealedTmp: `ow_${ACC}.sdb.tmp`,
    });
  });
});

describe('sealDbFiles', () => {
  it('seal leaves no plaintext file', () => {
    f.files.set(N.plain, plainEntry());
    sealDbFiles(f.ops, ACC, KEY);
    expect([...f.files.keys()]).toEqual([N.sealed]);
    expect(f.files.get(N.sealed)).toEqual(sealedEntry());
  });

  it('seal run twice is a no-op', () => {
    f.files.set(N.plain, plainEntry());
    sealDbFiles(f.ops, ACC, KEY);
    sealDbFiles(f.ops, ACC, KEY);
    expect([...f.files.keys()]).toEqual([N.sealed]);
  });

  it('with no database at all does nothing', () => {
    sealDbFiles(f.ops, ACC, KEY);
    expect(f.files.size).toBe(0);
  });

  it('a crash after the rename (both files present) is finished by the next seal', () => {
    f.files.set(N.plain, plainEntry());
    f.files.set(N.sealed, sealedEntry());
    sealDbFiles(f.ops, ACC, KEY);
    expect([...f.files.keys()]).toEqual([N.sealed]);
  });

  it('a stale .sdb.tmp is deleted and redone', () => {
    f.files.set(N.plain, plainEntry());
    f.files.set(N.sealedTmp, { key: KEY_HEX, userVersion: 1, counts: {} });
    sealDbFiles(f.ops, ACC, KEY);
    expect([...f.files.keys()]).toEqual([N.sealed]);
    expect(f.files.get(N.sealed)).toEqual(sealedEntry());
  });

  it('export throwing (disk full) leaves .db and no tmp, throws DbMigrationError', () => {
    f.files.set(N.plain, plainEntry());
    f.fail.export = new Error('disk full');
    expect(() => sealDbFiles(f.ops, ACC, KEY)).toThrow(DbMigrationError);
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('a count mismatch in the check aborts and keeps .db', () => {
    f.files.set(N.plain, plainEntry());
    f.fail.skewCopy = true;
    expect(() => sealDbFiles(f.ops, ACC, KEY)).toThrow(DbMigrationError);
    expect([...f.files.keys()]).toEqual([N.plain]);
    expect(f.files.get(N.plain)).toEqual(plainEntry());
  });

  it('a failing check of the copy aborts and keeps .db', () => {
    f.files.set(N.plain, plainEntry());
    f.fail.check = N.sealedTmp;
    expect(() => sealDbFiles(f.ops, ACC, KEY)).toThrow(DbMigrationError);
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('a failing rename aborts and keeps .db', () => {
    f.files.set(N.plain, plainEntry());
    f.fail.rename = true;
    expect(() => sealDbFiles(f.ops, ACC, KEY)).toThrow(DbMigrationError);
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('no error message contains the key bytes in hex', () => {
    f.files.set(N.plain, plainEntry());
    f.fail.export = new Error(`ATTACH DATABASE 'x' AS dst KEY "x'${KEY_HEX}'" failed`);
    let thrown: unknown;
    try {
      sealDbFiles(f.ops, ACC, KEY);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(DbMigrationError);
    expect(String((thrown as Error).message)).not.toContain(KEY_HEX);
    expect(String((thrown as Error).stack)).not.toContain(KEY_HEX);
    expect((thrown as Error & { cause?: unknown }).cause).toBeUndefined();
  });
});

describe('unsealDbFiles', () => {
  it('unseal writes a checked plain copy and keeps .sdb until prepareOpen(plain)', () => {
    f.files.set(N.sealed, sealedEntry());
    unsealDbFiles(f.ops, ACC, KEY);
    expect([...f.files.keys()].sort()).toEqual([N.plain, N.sealed].sort());
    expect(f.files.get(N.plain)).toEqual(plainEntry());
    expect(prepareOpen(f.ops, ACC, 'plain')).toBe('plain');
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('unseal with a plain file already there is a no-op', () => {
    f.files.set(N.sealed, sealedEntry());
    f.files.set(N.plain, plainEntry());
    unsealDbFiles(f.ops, ACC, KEY);
    expect([...f.files.keys()].sort()).toEqual([N.plain, N.sealed].sort());
  });

  it('a stale .db.tmp is deleted and redone', () => {
    f.files.set(N.sealed, sealedEntry());
    f.files.set(N.plainTmp, { key: null, userVersion: 1, counts: {} });
    unsealDbFiles(f.ops, ACC, KEY);
    expect(f.files.has(N.plainTmp)).toBe(false);
    expect(f.files.get(N.plain)).toEqual(plainEntry());
  });

  it('export throwing leaves .sdb and no tmp, throws DbMigrationError', () => {
    f.files.set(N.sealed, sealedEntry());
    f.fail.export = new Error(`disk full ${KEY_HEX}`);
    expect(() => unsealDbFiles(f.ops, ACC, KEY)).toThrow(DbMigrationError);
    expect([...f.files.keys()]).toEqual([N.sealed]);
  });

  it('a count mismatch aborts and keeps only .sdb', () => {
    f.files.set(N.sealed, sealedEntry());
    f.fail.skewCopy = true;
    expect(() => unsealDbFiles(f.ops, ACC, KEY)).toThrow(DbMigrationError);
    expect([...f.files.keys()]).toEqual([N.sealed]);
  });
});

describe('prepareOpen', () => {
  it('no file at all is new', () => {
    expect(prepareOpen(f.ops, ACC, 'plain')).toBe('new');
    expect(prepareOpen(f.ops, ACC, 'sealed')).toBe('new');
  });

  it('deletes both temporary files', () => {
    f.files.set(N.plain, plainEntry());
    f.files.set(N.plainTmp, plainEntry());
    f.files.set(N.sealedTmp, sealedEntry());
    expect(prepareOpen(f.ops, ACC, 'plain')).toBe('plain');
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('prepareOpen(sealed) with both files deletes .db', () => {
    f.files.set(N.plain, plainEntry());
    f.files.set(N.sealed, sealedEntry());
    expect(prepareOpen(f.ops, ACC, 'sealed')).toBe('sealed');
    expect([...f.files.keys()]).toEqual([N.sealed]);
  });

  it('prepareOpen(plain) with both files deletes .sdb', () => {
    f.files.set(N.plain, plainEntry());
    f.files.set(N.sealed, sealedEntry());
    expect(prepareOpen(f.ops, ACC, 'plain')).toBe('plain');
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('prepareOpen(plain) with only .sdb deletes it and returns new', () => {
    f.files.set(N.sealed, sealedEntry());
    expect(prepareOpen(f.ops, ACC, 'plain')).toBe('new');
    expect(f.files.size).toBe(0);
  });

  it('prepareOpen(sealed) with only .db (seal failed) opens the plain file', () => {
    f.files.set(N.plain, plainEntry());
    expect(prepareOpen(f.ops, ACC, 'sealed')).toBe('plain');
    expect([...f.files.keys()]).toEqual([N.plain]);
  });

  it('prepareOpen(sealed) with only .sdb opens it', () => {
    f.files.set(N.sealed, sealedEntry());
    expect(prepareOpen(f.ops, ACC, 'sealed')).toBe('sealed');
  });
});
