import { Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { schema } from './schema';

export type AppDb = ReturnType<typeof createDb>;
/** Either the database or a (sync) transaction handle. */
export type DbOrTx = AppDb | Parameters<Parameters<AppDb['transaction']>[0]>[0];

function createDb(client: Database.Database) {
  return drizzle(client, { schema, casing: 'snake_case' });
}

/**
 * Migrations live in `<package root>/drizzle`. This file sits at `src/db/` (tests, source tree)
 * or is bundled into `dist/main.js`; the Dockerfile copies `drizzle/` next to `dist/`.
 * `MIGRATIONS_DIR` overrides the lookup.
 */
export function resolveMigrationsDir(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    resolve(__dirname, '../../drizzle'), // src/db -> apps/server/drizzle
    resolve(__dirname, '../drizzle'), // dist -> apps/server/drizzle
    resolve(process.cwd(), 'drizzle'),
  ].filter((p): p is string => !!p);
  const found = candidates.find((p) => existsSync(join(p, 'meta', '_journal.json')));
  if (!found) throw new Error('Migrations folder not found');
  return found;
}

export function openDatabase(dataDir: string, migrationsFolder: string = resolveMigrationsDir()): AppDb {
  const client = new Database(join(dataDir, 'weight-record.db'));
  client.pragma('journal_mode = WAL');
  client.pragma('foreign_keys = ON');
  client.pragma('busy_timeout = 5000');
  const db = createDb(client);
  new Logger('Database').log(`Migrations folder: ${migrationsFolder}`);
  migrate(db, { migrationsFolder });
  return db;
}

export function closeDatabase(db: AppDb): void {
  if (db.$client.open) db.$client.close();
}
