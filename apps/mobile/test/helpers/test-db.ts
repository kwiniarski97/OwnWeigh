import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { schema, type AppDb } from '../../src/db/schema';

/** In-memory database with the real migrations; one call = one account's database. */
export function makeTestDb(): AppDb {
  const db = drizzle(new Database(':memory:'), { schema, casing: 'snake_case' });
  migrate(db, { migrationsFolder: `${__dirname}/../../src/db/migrations` });
  return db;
}
