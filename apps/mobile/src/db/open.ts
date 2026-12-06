import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import migrations from './migrations/migrations';
import { schema, type AppDb } from './schema';

// Only this file may import expo-sqlite, so the repo stays runnable under vitest.
const open = new Map<string, SQLiteDatabase>();

const fileName = (key: string) => `wr_${key}.db`;

/** Same as drizzle's expo `migrate()`, but synchronous so the db is ready the moment it is returned. */
type Internals = {
  dialect: { migrate(queries: unknown[], session: unknown): void };
  session: unknown;
};
function migrateSync(db: object): void {
  const queries = migrations.journal.entries.map((entry) => {
    const sql = (migrations.migrations as Record<string, string>)[
      `m${String(entry.idx).padStart(4, '0')}`
    ];
    if (!sql) throw new Error(`Missing migration: ${entry.tag}`);
    return {
      sql: sql.split('--> statement-breakpoint'),
      bps: entry.breakpoints,
      folderMillis: entry.when,
      hash: '',
    };
  });
  const { dialect, session } = db as Internals;
  dialect.migrate(queries, session);
}

/** Opens (creating and migrating if needed) the database that belongs to one account. */
export function openAccountDb(key: string): AppDb {
  const existing = open.get(key);
  const sqlite = existing ?? openDatabaseSync(fileName(key), { enableChangeListener: true });
  open.set(key, sqlite);
  const db = drizzle(sqlite, { schema, casing: 'snake_case' });
  migrateSync(db);
  return db;
}

/** Closes and deletes an account's database file. */
export function deleteAccountDb(key: string): void {
  open.get(key)?.closeSync();
  open.delete(key);
  deleteDatabaseSync(fileName(key));
}
