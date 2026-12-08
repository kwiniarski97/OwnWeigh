import type { SQLiteDatabase } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import migrations from './migrations/migrations';
import { migrateSync } from './migrate';
import { schema, type AppDb } from './schema';
import { openDatabaseFile, nativeDbFileOps as ops } from './cipher-native';
import { DbMigrationError, dbNames, prepareOpen, sealDbFiles, unsealDbFiles } from './db-files';
import { deriveDbKey } from './db-key';

// Only this file and cipher-native.ts may import expo-sqlite, so the repo stays runnable under vitest.
const KEY_FORMAT = /^[0-9a-f]{16}$/;
const open = new Map<string, { sqlite: SQLiteDatabase; db: AppDb; keyed: boolean }>();

function checkKey(key: string): void {
  if (!KEY_FORMAT.test(key)) throw new Error('invalid account key');
}

function devWarn(message: string): void {
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn(message);
}

/**
 * Opens (creating and migrating if needed) the database of one account. `dataKey` null: lock off, the plain
 * file. Otherwise the SQLCipher file, sealing a plain one first; if sealing fails the plain file is opened
 * and sealing is retried at the next keyed open. Cached, so migrations run once per process.
 */
export function openAccountDb(accountKey: string, dataKey: Uint8Array | null): AppDb {
  checkKey(accountKey);
  const keyed = dataKey !== null;
  const cached = open.get(accountKey);
  if (cached?.keyed === keyed) return cached.db;
  if (cached) closeAccountDb(accountKey);
  const n = dbNames(accountKey);
  const dbKey = dataKey ? deriveDbKey(dataKey) : null;
  try {
    if (dbKey) {
      try {
        sealDbFiles(ops, accountKey, dbKey);
      } catch {
        devWarn('[db] could not encrypt the database; the plain file stays until the next unlock');
      }
    }
    const which = prepareOpen(ops, accountKey, keyed ? 'sealed' : 'plain');
    const sealed = which === 'sealed' || (which === 'new' && keyed);
    const sqlite = openDatabaseFile(sealed ? n.sealed : n.plain, sealed ? dbKey : null, {
      enableChangeListener: true,
    });
    const raw = drizzle(sqlite, { schema, casing: 'snake_case' });
    try {
      migrateSync(raw, migrations);
    } catch (e) {
      // not cached, so nothing else would ever close it
      try {
        sqlite.closeSync();
      } catch {
        // already closed
      }
      throw e;
    }
    const db = raw as unknown as AppDb;
    open.set(accountKey, { sqlite, db, keyed });
    return db;
  } finally {
    dbKey?.fill(0);
  }
}

/** Closes an account's database if open. */
export function closeAccountDb(accountKey: string): void {
  const entry = open.get(accountKey);
  open.delete(accountKey);
  try {
    entry?.sqlite.closeSync();
  } catch {
    // already closed
  }
}

/** Closes and deletes every file of an account's database (plain, sealed, temps, sidecars); fine if none exist. */
export function deleteAccountDb(accountKey: string): void {
  checkKey(accountKey);
  closeAccountDb(accountKey);
  const n = dbNames(accountKey);
  for (const name of [n.plain, n.sealed, n.plainTmp, n.sealedTmp]) {
    try {
      ops.remove(name);
    } catch {
      // gone, or retried at the next sign-out
    }
  }
}

/** Lock turned on: seals every account's database on the phone. Tries all, then throws if any failed. */
export function sealAccountDbs(dataKey: Uint8Array): void {
  const dbKey = deriveDbKey(dataKey);
  let failed = false;
  try {
    for (const k of ops.listAccountKeys()) {
      closeAccountDb(k);
      try {
        sealDbFiles(ops, k, dbKey);
      } catch {
        failed = true;
      }
    }
  } finally {
    dbKey.fill(0);
  }
  if (failed) throw new DbMigrationError('could not encrypt the database');
}

/** Lock turning off: writes a checked plain copy of every account's database. Stops at the first failure. */
export function unsealAccountDbs(dataKey: Uint8Array): void {
  const dbKey = deriveDbKey(dataKey);
  try {
    for (const k of ops.listAccountKeys()) {
      closeAccountDb(k);
      unsealDbFiles(ops, k, dbKey);
    }
  } finally {
    dbKey.fill(0);
  }
}
