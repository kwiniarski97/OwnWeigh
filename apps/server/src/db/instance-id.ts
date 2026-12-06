import { randomUUID } from 'node:crypto';
import { META_INSTANCE_ID_KEY } from '@wr/shared';
import { sql } from 'drizzle-orm';
import type { AppDb } from './database';

/** Creates the instance id if missing (never overwrites) and returns the stored value. */
export function ensureInstanceId(db: AppDb): string {
  const row = db.get<{ value: string }>(
    sql`INSERT INTO meta (key, value) VALUES (${META_INSTANCE_ID_KEY}, ${randomUUID()})
        ON CONFLICT(key) DO UPDATE SET value = meta.value
        RETURNING value`,
  );
  return row.value;
}
