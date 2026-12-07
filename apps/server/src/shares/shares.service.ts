import { Inject, Injectable } from '@nestjs/common';
import { type Category, CATEGORIES, newId, type ShareDto, type VisibilityEntry } from '@ow/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { AppException } from '../common/errors';
import type { AppDb, DbOrTx } from '../db/database';
import { DB } from '../db/db.module';
import { nextRev } from '../db/rev';
import { shareCategories, shares, users } from '../db/schema';

const sortCategories = (cs: string[]): Category[] => CATEGORIES.filter((c) => cs.includes(c));

@Injectable()
export class SharesService {
  constructor(@Inject(DB) private readonly db: AppDb) {}

  private dto(tx: DbOrTx, shareId: string): ShareDto {
    const row = tx
      .select({
        id: shares.id,
        recipientId: shares.recipientId,
        recipientDisplayName: users.displayName,
        createdAt: shares.createdAt,
        updatedAt: shares.updatedAt,
      })
      .from(shares)
      .innerJoin(users, eq(users.id, shares.recipientId))
      .where(eq(shares.id, shareId))
      .get();
    if (!row) throw new AppException('SHARE_NOT_FOUND', 404);
    const cats = tx.select({ c: shareCategories.category }).from(shareCategories).where(eq(shareCategories.shareId, shareId)).all();
    return { ...row, categories: sortCategories(cats.map((c) => c.c)) };
  }

  /** Active outgoing share owned by `ownerId`, else 404 (also for someone else's / revoked / unknown). */
  private owned(tx: DbOrTx, ownerId: string, id: string) {
    const row = tx
      .select()
      .from(shares)
      .where(and(eq(shares.id, id), eq(shares.ownerId, ownerId), isNull(shares.revokedAt)))
      .get();
    if (!row) throw new AppException('SHARE_NOT_FOUND', 404);
    return row;
  }

  listOutgoing(ownerId: string): ShareDto[] {
    return this.db.transaction((tx) =>
      tx
        .select({ id: shares.id })
        .from(shares)
        .where(and(eq(shares.ownerId, ownerId), isNull(shares.revokedAt)))
        .orderBy(asc(shares.createdAt), asc(shares.id))
        .all()
        .map((s) => this.dto(tx, s.id)),
    );
  }

  create(ownerId: string, recipientId: string, categories: Category[]): ShareDto {
    if (recipientId === ownerId) throw new AppException('CANNOT_SHARE_WITH_SELF', 400);
    return this.db.transaction((tx) => {
      if (!tx.select({ id: users.id }).from(users).where(eq(users.id, recipientId)).get()) {
        throw new AppException('USER_NOT_FOUND', 404);
      }
      const active = tx
        .select({ id: shares.id })
        .from(shares)
        .where(and(eq(shares.ownerId, ownerId), eq(shares.recipientId, recipientId), isNull(shares.revokedAt)))
        .get();
      if (active) throw new AppException('SHARE_EXISTS', 409);
      const now = Date.now();
      const id = newId();
      tx.insert(shares).values({ id, ownerId, recipientId, createdAt: now, updatedAt: now, revokedAt: null }).run();
      for (const category of categories) {
        tx.insert(shareCategories).values({ shareId: id, category, grantedRev: nextRev(tx) }).run();
      }
      return this.dto(tx, id);
    });
  }

  update(ownerId: string, id: string, categories: Category[]): ShareDto {
    return this.db.transaction((tx) => {
      this.owned(tx, ownerId, id);
      const existing = tx.select({ c: shareCategories.category }).from(shareCategories).where(eq(shareCategories.shareId, id)).all().map((r) => r.c);
      for (const c of existing) {
        if (!categories.includes(c as Category)) {
          tx.delete(shareCategories).where(and(eq(shareCategories.shareId, id), eq(shareCategories.category, c))).run();
        }
      }
      for (const category of categories) {
        if (!existing.includes(category)) {
          tx.insert(shareCategories).values({ shareId: id, category, grantedRev: nextRev(tx) }).run();
        }
      }
      tx.update(shares).set({ updatedAt: Date.now() }).where(eq(shares.id, id)).run();
      return this.dto(tx, id);
    });
  }

  revoke(ownerId: string, id: string): void {
    this.db.transaction((tx) => {
      this.owned(tx, ownerId, id);
      const now = Date.now();
      tx.update(shares).set({ revokedAt: now, updatedAt: now }).where(eq(shares.id, id)).run();
      tx.delete(shareCategories).where(eq(shareCategories.shareId, id)).run();
    });
  }

  /** What `userId` may see: active shares TO them. Pass `tx` to read inside a caller's snapshot. */
  visibilityFor(
    userId: string,
    tx: DbOrTx = this.db,
  ): { entries: VisibilityEntry[]; grants: Map<string, Map<Category, number>> } {
    const rows = tx
      .select({
        ownerId: shares.ownerId,
        displayName: users.displayName,
        category: shareCategories.category,
        grantedRev: shareCategories.grantedRev,
      })
      .from(shares)
      .innerJoin(shareCategories, eq(shareCategories.shareId, shares.id))
      .innerJoin(users, eq(users.id, shares.ownerId))
      .where(and(eq(shares.recipientId, userId), isNull(shares.revokedAt)))
      .orderBy(asc(shares.createdAt), asc(shares.id))
      .all();
    const grants = new Map<string, Map<Category, number>>();
    const names = new Map<string, string>();
    for (const r of rows) {
      names.set(r.ownerId, r.displayName);
      const m = grants.get(r.ownerId) ?? new Map<Category, number>();
      m.set(r.category as Category, r.grantedRev);
      grants.set(r.ownerId, m);
    }
    const entries = [...grants].map(([ownerId, m]) => ({
      ownerId,
      displayName: names.get(ownerId) as string,
      categories: CATEGORIES.filter((c) => m.has(c)),
    }));
    return { entries, grants };
  }
}
