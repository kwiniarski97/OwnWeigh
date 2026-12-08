import { Directory, File } from 'expo-file-system';
import {
  defaultDatabaseDirectory,
  deleteDatabaseSync,
  openDatabaseSync,
  type SQLiteDatabase,
  type SQLiteOpenOptions,
} from 'expo-sqlite';
import { DETACH_SQL, EXPORT_SQL, attachSql, copyUserVersionSql } from './cipher-sql';
import { DbCheckError, type DbCheck, type DbFileOps } from './db-files';
import { keyPragmaValue } from './db-key';

// The second file allowed to import expo-sqlite (with open.ts). Every caught error is replaced by one with a
// fixed message: native SQLite errors can quote the statement, and the statements here carry the key.

const ACCOUNT_FILE = /^ow_([0-9a-f]{16})\.(db|sdb)$/;
const SIDECARS = ['-journal', '-wal', '-shm'];

const dirPath = (): string => String(defaultDatabaseDirectory).replace(/^file:\/\//, '');
const fullPath = (name: string): string => `${dirPath()}/${name}`;
const fileOf = (name: string): File => new File(`file://${fullPath(name)}`);

function tryClose(db: SQLiteDatabase | undefined): void {
  try {
    db?.closeSync();
  } catch {
    // already closed
  }
}

/** Opens `name` in the database directory; keyed when `key` is set. Reads sqlite_master to prove the key. */
export function openDatabaseFile(
  name: string,
  key: Uint8Array | null,
  options: SQLiteOpenOptions = {},
): SQLiteDatabase {
  let db: SQLiteDatabase | undefined;
  try {
    db = openDatabaseSync(name, options, dirPath());
    if (key) db.execSync(`PRAGMA key = ${keyPragmaValue(key)}`);
    db.getFirstSync('SELECT count(*) FROM sqlite_master');
    return db;
  } catch {
    tryClose(db);
    throw new Error('could not open the database');
  }
}

function firstValue(row: unknown): unknown {
  return row && typeof row === 'object' ? Object.values(row)[0] : undefined;
}

function exists(name: string): boolean {
  return fileOf(name).exists;
}

function remove(name: string): void {
  try {
    if (exists(name)) deleteDatabaseSync(name, dirPath());
    for (const s of SIDECARS) {
      const f = fileOf(name + s);
      if (f.exists) f.delete();
    }
  } catch {
    throw new Error('could not delete a database file');
  }
}

export const nativeDbFileOps: DbFileOps = {
  exists,
  remove,

  rename(from, to) {
    remove(to);
    try {
      fileOf(from).moveSync(fileOf(to));
    } catch {
      throw new Error('could not rename a database file');
    }
  },

  exportTo(from, fromKey, to, toKey) {
    remove(to);
    const src = openDatabaseFile(from, fromKey);
    try {
      const version = Number(firstValue(src.getFirstSync('PRAGMA user_version')));
      src.execSync(attachSql(fullPath(to), toKey));
      try {
        src.getFirstSync(EXPORT_SQL);
        src.execSync(copyUserVersionSql(version));
      } finally {
        src.execSync(DETACH_SQL);
      }
    } catch {
      throw new Error('database export failed');
    } finally {
      tryClose(src);
    }
  },

  check(name, key): DbCheck {
    let db: SQLiteDatabase | undefined;
    try {
      db = openDatabaseFile(name, key);
      if (key && db.getAllSync('PRAGMA cipher_integrity_check').length > 0) throw new Error('hmac');
      if (firstValue(db.getFirstSync('PRAGMA quick_check')) !== 'ok')
        throw new Error('quick_check');
      const userVersion = Number(firstValue(db.getFirstSync('PRAGMA user_version')));
      const tables = db.getAllSync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      );
      const counts: Record<string, number> = {};
      for (const t of tables) {
        const q = `SELECT count(*) FROM "${t.name.replace(/"/g, '""')}"`;
        counts[t.name] = Number(firstValue(db.getFirstSync(q)));
      }
      return { userVersion, counts };
    } catch {
      throw new DbCheckError('database check failed');
    } finally {
      tryClose(db);
    }
  },

  listAccountKeys() {
    const dir = new Directory(`file://${dirPath()}`);
    if (!dir.exists) return [];
    const keys = new Set<string>();
    for (const entry of dir.list()) {
      const m = ACCOUNT_FILE.exec(entry.name);
      if (entry instanceof File && m) keys.add(m[1]);
    }
    return [...keys];
  },
};
