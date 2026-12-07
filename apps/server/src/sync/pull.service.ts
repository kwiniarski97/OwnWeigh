import { Inject, Injectable } from '@nestjs/common';
import { compareCursor, type Cursor, decodeCursor, encodeCursor, type PullResponse } from '@ow/shared';
import { and, asc, eq, gt, or, type SQL, sql } from 'drizzle-orm';
import { AppException } from '../common/errors';
import type { AppDb, DbOrTx } from '../db/database';
import { DB } from '../db/db.module';
import { InstanceService } from '../db/instance';
import { records } from '../db/schema';
import { SharesService } from '../shares/shares.service';
import type { User } from '../users/users.service';
import { fromRow, type RecordRow } from './record-codec';

type Candidate = { row: RecordRow; vrev: number };

/** `(vrev, id) > (c.vrev, c.id)`: the `vrev >= c.vrev` pre-filter plus the strict cut, so LIMIT counts only rows past the cursor. */
const after = (vrev: SQL, c: Cursor): SQL => or(gt(vrev, c.vrev), and(eq(vrev, c.vrev), gt(records.id, c.id))) as SQL;

/**
 * Visible rev: own records → `rev`; records shared via a category granted at `g` → `max(rev, g)`,
 * so a (re-)grant delivers older records above any cursor taken before it. Tombstones are included.
 * Pages are ordered by `(vrev, id)`; the cursor is the last item's `(vrev, id)`.
 */
@Injectable()
export class PullService {
  constructor(
    @Inject(DB) private readonly db: AppDb,
    private readonly shares: SharesService,
    private readonly instance: InstanceService,
  ) {}

  pull(user: User, since: string, limit: number): PullResponse {
    let c: Cursor;
    try {
      c = decodeCursor(since);
    } catch {
      throw new AppException('VALIDATION_FAILED', 400);
    }
    // One read transaction: the visibility map and the records come from the same snapshot.
    return this.db.transaction((tx) => {
      const { entries, grants } = this.shares.visibilityFor(user.id, tx);
      const candidates: Candidate[] = this.source(tx, eq(records.ownerId, user.id), sql`${records.rev}`, c, limit);
      for (const [ownerId, cats] of grants) {
        for (const [category, g] of cats) {
          const where = and(eq(records.ownerId, ownerId), eq(records.category, category)) as SQL;
          candidates.push(...this.source(tx, where, sql`max(${records.rev}, ${g})`, c, limit));
        }
      }
      // Each source returned its first limit+1 rows past the cursor, so their union holds the global first limit+1.
      const taken = candidates
        .filter((x) => compareCursor({ vrev: x.vrev, id: x.row.id }, c) > 0)
        .sort((x, y) => compareCursor({ vrev: x.vrev, id: x.row.id }, { vrev: y.vrev, id: y.row.id }))
        .slice(0, limit + 1);
      const page = taken.slice(0, limit);
      const last = page.at(-1);
      return {
        records: page.map((x) => fromRow(x.row)),
        visibility: entries,
        cursor: last ? encodeCursor({ vrev: last.vrev, id: last.row.id }) : since,
        hasMore: taken.length > limit,
        instanceId: this.instance.id,
      };
    });
  }

  private source(tx: DbOrTx, where: SQL, vrevExpr: SQL, c: Cursor, limit: number): Candidate[] {
    const vrev = vrevExpr.mapWith(Number);
    return tx
      .select({ row: records, vrev })
      .from(records)
      .where(and(where, after(vrev, c)))
      .orderBy(asc(vrev), asc(records.id))
      .limit(limit + 1)
      .all();
  }
}
