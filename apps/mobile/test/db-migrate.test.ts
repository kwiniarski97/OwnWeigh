import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import { migrateSync, type MigrationBundle } from '../src/db/migrate';
import { schema } from '../src/db/schema';

const dir = join(__dirname, '../src/db/migrations');
const journal = JSON.parse(
  readFileSync(join(dir, 'meta/_journal.json'), 'utf8'),
) as MigrationBundle['journal'];
const bundle: MigrationBundle = {
  journal,
  migrations: Object.fromEntries(
    journal.entries.map((e) => [
      `m${String(e.idx).padStart(4, '0')}`,
      readFileSync(join(dir, `${e.tag}.sql`), 'utf8'),
    ]),
  ),
};

describe('migrateSync (the open.ts migration path)', () => {
  it('creates every table and a second run is a no-op', () => {
    const sqlite = new Database(':memory:');
    const db = drizzle(sqlite, { schema, casing: 'snake_case' });
    migrateSync(db, bundle);
    const tables = () =>
      (
        sqlite.prepare("select name from sqlite_master where type='table'").all() as {
          name: string;
        }[]
      ).map((r) => r.name);
    for (const t of ['profile', 'weight_entries', 'shots', 'kv', 'reminder_rules'])
      expect(tables()).toContain(t);
    const applied = sqlite.prepare('select count(*) as n from __drizzle_migrations').get() as {
      n: number;
    };
    migrateSync(db, bundle);
    expect(sqlite.prepare('select count(*) as n from __drizzle_migrations').get()).toEqual(applied);
  });

  it('fails loudly on a missing migration', () => {
    const db = drizzle(new Database(':memory:'), { schema, casing: 'snake_case' });
    expect(() => migrateSync(db, { journal, migrations: {} })).toThrow(/Missing migration/);
  });
});
