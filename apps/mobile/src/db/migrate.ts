export type MigrationBundle = {
  journal: { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };
  migrations: Record<string, string>;
};

type Internals = {
  dialect: { migrate(queries: unknown[], session: unknown): void };
  session: unknown;
};

/**
 * Synchronous twin of drizzle's expo `migrate()` (the public one is async).
 * It mirrors drizzle-orm/expo-sqlite/migrator `readMigrationFiles` and the internal
 * `db.dialect.migrate(queries, db.session)`. Re-check against the source on EVERY drizzle-orm upgrade
 * (the version is pinned exactly in package.json for that reason).
 */
export function migrateSync(db: object, bundle: MigrationBundle): void {
  const queries = bundle.journal.entries.map((entry) => {
    const sql = bundle.migrations[`m${String(entry.idx).padStart(4, '0')}`];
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
