import type { SideEffectTag } from '@ow/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { insertOwn, softDeleteOwn, updateOwn } from '../../db/repo';
import { checkins, sideEffects, type AppDb } from '../../db/schema';

export type SideEffectInput = { tag: SideEffectTag; customName?: string; severity: 1 | 2 | 3 };
export type CheckinInput = {
  at: number;
  mood: number;
  note: string | null;
  sideEffects: SideEffectInput[];
};

/** Side effects are matched by tag, and by name for the free-text "custom" tag. */
function keyOf(tag: string, customName: string | null | undefined): string {
  return tag === 'custom' ? `custom:${customName ?? ''}` : tag;
}

function liveSideEffects(db: AppDb, me: string, checkinId: string) {
  return db
    .select()
    .from(sideEffects)
    .where(
      and(
        eq(sideEffects.checkinId, checkinId),
        eq(sideEffects.ownerId, me),
        isNull(sideEffects.deletedAt),
      ),
    )
    .all();
}

/** My live check-in with its live side effects, or null (missing, deleted or someone else's). */
export function getOwnCheckin(db: AppDb, me: string, id: string) {
  const row = db.select().from(checkins).where(eq(checkins.id, id)).limit(1).all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me) return null;
  return { ...row, sideEffects: liveSideEffects(db, me, id) };
}

function insertSideEffect(
  db: AppDb,
  me: string,
  checkinId: string,
  s: SideEffectInput,
  now: number,
): void {
  insertOwn(
    db,
    'side_effects',
    {
      ownerId: me,
      checkinId,
      tag: s.tag,
      customName: s.tag === 'custom' ? (s.customName ?? null) : null,
      severity: s.severity,
    },
    now,
  );
}

/** Inserts a check-in of mine and its side effects in one transaction. Returns the check-in id. */
export function saveCheckin(db: AppDb, me: string, input: CheckinInput, now: number): string {
  return db.transaction((tx) => {
    const { id } = insertOwn(
      tx,
      'checkins',
      { ownerId: me, at: input.at, mood: input.mood, note: input.note },
      now,
    );
    for (const s of input.sideEffects) insertSideEffect(tx, me, id, s, now);
    return id;
  });
}

/** Replaces the check-in fields and its side-effect set: kept ones updated, removed ones soft-deleted, new ones inserted. */
export function updateCheckin(
  db: AppDb,
  me: string,
  id: string,
  input: CheckinInput,
  now: number,
): void {
  db.transaction((tx) => {
    if (getOwnCheckin(tx, me, id) === null) throw new Error('checkin row not found');
    updateOwn(tx, 'checkins', id, { at: input.at, mood: input.mood, note: input.note }, now);
    const wanted = new Map(input.sideEffects.map((s) => [keyOf(s.tag, s.customName), s]));
    for (const row of liveSideEffects(tx, me, id)) {
      const key = keyOf(row.tag, row.customName);
      const next = wanted.get(key);
      if (next === undefined) softDeleteOwn(tx, 'side_effects', row.id, now);
      else {
        if (next.severity !== row.severity)
          updateOwn(tx, 'side_effects', row.id, { severity: next.severity }, now);
        wanted.delete(key);
      }
    }
    for (const s of wanted.values()) insertSideEffect(tx, me, id, s, now);
  });
}
