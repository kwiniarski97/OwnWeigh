/**
 * Which account database file is the real one, and how to move between plain and sealed (SQLCipher) without
 * losing data. Pure: the file work is done through DbFileOps, so this runs under vitest.
 *
 * - `ow_<k>.db` plain, `ow_<k>.sdb` sealed. A non-tmp file exists only after its copy passed the check: the
 *   rename is the commit. A `.tmp` is never trusted.
 * - When both exist, the lock mode decides: on → `.sdb` wins, off → `.db` wins. Both are equal then (neither
 *   is opened while the other exists: prepareOpen deletes the loser first).
 */

export type DbName = { plain: string; sealed: string; plainTmp: string; sealedTmp: string };
export type DbCheck = { userVersion: number; counts: Record<string, number> };

export type DbFileOps = {
  exists(name: string): boolean;
  /** Deletes the file and its -journal/-wal/-shm; fine if missing. */
  remove(name: string): void;
  rename(from: string, to: string): void;
  exportTo(from: string, fromKey: Uint8Array | null, to: string, toKey: Uint8Array | null): void;
  /** Opens with the key and checks integrity; throws DbCheckError. */
  check(name: string, key: Uint8Array | null): DbCheck;
  listAccountKeys(): string[];
};

export class DbCheckError extends Error {
  override name = 'DbCheckError';
}

/** Never carries the original error: native SQLite messages may quote the statement, and with it the key. */
export class DbMigrationError extends Error {
  override name = 'DbMigrationError';
}

export function dbNames(accountKey: string): DbName {
  const base = `ow_${accountKey}`;
  return {
    plain: `${base}.db`,
    sealed: `${base}.sdb`,
    plainTmp: `${base}.db.tmp`,
    sealedTmp: `${base}.sdb.tmp`,
  };
}

function removeIfExists(ops: DbFileOps, name: string): void {
  if (ops.exists(name)) ops.remove(name);
}

function sameContent(a: DbCheck, b: DbCheck): boolean {
  if (a.userVersion !== b.userVersion) return false;
  const ka = Object.keys(a.counts).sort();
  const kb = Object.keys(b.counts).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a.counts[k] === b.counts[k]);
}

/** Copies `from` into `tmp`, checks both, and renames tmp → `to`. On any failure the tmp is gone and `from` untouched. */
function copyChecked(
  ops: DbFileOps,
  from: string,
  fromKey: Uint8Array | null,
  tmp: string,
  to: string,
  toKey: Uint8Array | null,
  what: string,
): void {
  try {
    ops.exportTo(from, fromKey, tmp, toKey);
    const source = ops.check(from, fromKey);
    const copy = ops.check(tmp, toKey);
    if (!sameContent(source, copy)) throw new Error('mismatch');
    ops.rename(tmp, to);
  } catch {
    try {
      removeIfExists(ops, tmp);
    } catch {
      // prepareOpen deletes it later
    }
    throw new DbMigrationError(`could not ${what} the database`);
  }
}

/** Lock on: makes `.sdb` the only file. Idempotent and crash-safe; `.db` is deleted only after `.sdb` passed the check. */
export function sealDbFiles(ops: DbFileOps, accountKey: string, dbKey: Uint8Array): void {
  const n = dbNames(accountKey);
  removeIfExists(ops, n.sealedTmp);
  if (!ops.exists(n.sealed)) {
    if (!ops.exists(n.plain)) return;
    copyChecked(ops, n.plain, null, n.sealedTmp, n.sealed, dbKey, 'encrypt');
  }
  removeIfExists(ops, n.plain);
}

/** Lock off: writes a checked `.db`. Keeps `.sdb`, so a disable that fails later needs no re-encrypt. */
export function unsealDbFiles(ops: DbFileOps, accountKey: string, dbKey: Uint8Array): void {
  const n = dbNames(accountKey);
  removeIfExists(ops, n.plainTmp);
  if (ops.exists(n.plain) || !ops.exists(n.sealed)) return;
  copyChecked(ops, n.sealed, dbKey, n.plainTmp, n.plain, null, 'decrypt');
}

/** Cleans up before an open and says which file to open; `new` when there is none. */
export function prepareOpen(
  ops: DbFileOps,
  accountKey: string,
  mode: 'plain' | 'sealed',
): 'plain' | 'sealed' | 'new' {
  const n = dbNames(accountKey);
  removeIfExists(ops, n.plainTmp);
  removeIfExists(ops, n.sealedTmp);
  const plain = ops.exists(n.plain);
  const sealed = ops.exists(n.sealed);
  if (mode === 'sealed') {
    if (sealed) {
      if (plain) ops.remove(n.plain);
      return 'sealed';
    }
    return plain ? 'plain' : 'new';
  }
  if (sealed) {
    // Lock off with a sealed file: its key is gone (or it lost to a checked plain copy).
    ops.remove(n.sealed);
    if (!plain && typeof __DEV__ !== 'undefined' && __DEV__)
      console.warn('[db] sealed database without a key deleted; sync restores it');
  }
  return plain ? 'plain' : 'new';
}
