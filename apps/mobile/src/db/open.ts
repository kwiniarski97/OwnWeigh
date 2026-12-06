import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import migrations from './migrations/migrations';
import { migrateSync } from './migrate';
import { schema, type AppDb } from './schema';

// Only this file may import expo-sqlite, so the repo stays runnable under vitest.
const KEY_FORMAT = /^[0-9a-f]{16}$/;
const open = new Map<string, { sqlite: SQLiteDatabase; db: AppDb }>();

const fileName = (key: string) => `wr_${key}.db`;

function checkKey(key: string): void {
  if (!KEY_FORMAT.test(key)) throw new Error('invalid account key');
}

/** Opens (creating and migrating if needed) the database of one account. Cached, so migrations run once per process. */
export function openAccountDb(key: string): AppDb {
  checkKey(key);
  const cached = open.get(key);
  if (cached) return cached.db;
  const sqlite = openDatabaseSync(fileName(key), { enableChangeListener: true });
  const raw = drizzle(sqlite, { schema, casing: 'snake_case' });
  migrateSync(raw, migrations);
  const db = raw as unknown as AppDb;
  open.set(key, { sqlite, db });
  return db;
}

/** Closes and deletes an account's database file; fine if it never existed. */
export function deleteAccountDb(key: string): void {
  checkKey(key);
  const entry = open.get(key);
  open.delete(key);
  try {
    entry?.sqlite.closeSync();
  } catch {
    // already closed
  }
  try {
    deleteDatabaseSync(fileName(key));
  } catch {
    // no such file
  }
}
