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
    for (const t of [
      'profile',
      'weight_entries',
      'shots',
      'kv',
      'reminder_rules',
      'measurement_sessions',
      'photos',
    ])
      expect(tables()).toContain(t);
    const applied = sqlite.prepare('select count(*) as n from __drizzle_migrations').get() as {
      n: number;
    };
    migrateSync(db, bundle);
    expect(sqlite.prepare('select count(*) as n from __drizzle_migrations').get()).toEqual(applied);
  });

  it('upgrades a 0000 database that already holds measurement entries', () => {
    const sqlite = new Database(':memory:');
    const db = drizzle(sqlite, { schema, casing: 'snake_case' });
    const first = { entries: journal.entries.filter((e) => e.idx === 0) };
    migrateSync(db, { journal: first, migrations: bundle.migrations });
    sqlite
      .prepare(
        'insert into measurement_entries (id, owner_id, created_at, updated_at, type_id, measured_at, value_cm) values (?, ?, 1, 1, ?, 1, 50)',
      )
      .run('e', 'o', 't');
    expect(() => migrateSync(db, bundle)).not.toThrow();
    const cols = (
      sqlite.prepare('pragma table_info(measurement_entries)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(cols).toContain('session_id');
    expect(cols).not.toContain('measured_at');
  });

  it('fails loudly on a missing migration', () => {
    const db = drizzle(new Database(':memory:'), { schema, casing: 'snake_case' });
    expect(() => migrateSync(db, { journal, migrations: {} })).toThrow(/Missing migration/);
  });
});
