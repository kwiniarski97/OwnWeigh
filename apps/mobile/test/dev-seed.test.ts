import { and, eq, isNull } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { seedWeights } from '../src/features/charts/dev-seed';
import { weightEntries } from '../src/db/schema';

describe('seedWeights', () => {
  it('inserts 30 weights of mine over about 60 days', () => {
    const db = makeTestDb();
    const me = newId();
    const now = Date.UTC(2026, 11, 7);
    expect(seedWeights(db, me, now)).toBe(30);
    const rows = db
      .select()
      .from(weightEntries)
      .where(and(eq(weightEntries.ownerId, me), isNull(weightEntries.deletedAt)))
      .all();
    expect(rows).toHaveLength(30);
    expect(Math.min(...rows.map((r) => r.measuredAt))).toBeGreaterThanOrEqual(
      now - 60 * 86_400_000,
    );
    expect(Math.max(...rows.map((r) => r.measuredAt))).toBeLessThan(now);
  });
});
