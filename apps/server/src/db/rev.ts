import { sql } from 'drizzle-orm';
import type { DbOrTx } from './database';

/** Increments the global rev sequence. Call inside the same transaction as the write. */
export function nextRev(tx: DbOrTx): number {
  const row = tx.get<{ value: string }>(
    sql`INSERT INTO meta (key, value) VALUES ('rev', '1')
        ON CONFLICT(key) DO UPDATE SET value = CAST(meta.value AS INTEGER) + 1
        RETURNING value`,
  );
  return Number(row.value);
}
