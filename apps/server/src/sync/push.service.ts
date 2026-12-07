import { Inject, Injectable } from '@nestjs/common';
import { type PushResponse, type PushResult, shouldServerAccept, syncRecordSchema } from '@ow/shared';
import { eq } from 'drizzle-orm';
import { type AppDb } from '../db/database';
import { DB } from '../db/db.module';
import { nextRev } from '../db/rev';
import { records } from '../db/schema';
import type { User } from '../users/users.service';
import { toRow } from './record-codec';

@Injectable()
export class PushService {
  constructor(@Inject(DB) private readonly db: AppDb) {}

  /** `raw` records are already shape-checked (id string); each is fully validated here. */
  push(user: User, raw: { id: string }[]): PushResponse {
    return {
      results: this.db.transaction((tx) => {
        // M5: a concurrent DELETE /api/me between the auth guard and this transaction makes the insert fail on the
        // owner FK -> 500 INTERNAL. Acceptable (rare); it is logged without any record data.
        const out: PushResult[] = [];
        for (const item of raw) {
          const reject = (code: 'VALIDATION_FAILED' | 'NOT_OWNER'): PushResult => ({ id: item.id, status: 'rejected', code });
          const parsed = syncRecordSchema.safeParse(item);
          if (!parsed.success) {
            out.push(reject('VALIDATION_FAILED'));
            continue;
          }
          const rec = parsed.data;
          // Id rules (profile id, built-in type ids, v7) are enforced by the shared schema above.
          if (rec.ownerId !== user.id) {
            out.push(reject('NOT_OWNER'));
            continue;
          }
          const stored = tx.select().from(records).where(eq(records.id, rec.id)).get();
          if (stored && stored.ownerId !== user.id) {
            out.push(reject('NOT_OWNER'));
            continue;
          }
          if (stored && stored.entity !== rec.entity) {
            out.push(reject('VALIDATION_FAILED'));
            continue;
          }
          if (!shouldServerAccept(stored ? { updatedAt: stored.updatedAt, deleted: stored.deletedAt !== null } : null, rec)) {
            out.push({ id: rec.id, status: 'ignored' });
            continue;
          }
          const rev = nextRev(tx);
          const row = { ...toRow(rec), rev };
          tx.insert(records).values(row).onConflictDoUpdate({ target: records.id, set: row }).run();
          out.push({ id: rec.id, status: 'accepted', rev });
        }
        return out;
      }),
    };
  }
}
