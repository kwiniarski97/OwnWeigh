import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import { USERINFO, type UserinfoFetcher } from '../auth/userinfo';
import type { VerifiedClaims } from '../auth/token-verifier';
import type { AppDb } from '../db/database';
import { DB } from '../db/db.module';
import { records, shares, users } from '../db/schema';
import { PhotoStore } from '../photos/photo-store';

export type User = typeof users.$inferSelect;

@Injectable()
export class UsersService {
  private readonly logger = new Logger('UsersService');

  constructor(
    @Inject(DB) private readonly db: AppDb,
    @Inject(USERINFO) private readonly userinfo: UserinfoFetcher,
    private readonly photos: PhotoStore,
  ) {}

  private find(iss: string, sub: string): User | undefined {
    return this.db
      .select()
      .from(users)
      .where(and(eq(users.oidcIssuer, iss), eq(users.oidcSubject, sub)))
      .get();
  }

  async findOrCreate(claims: VerifiedClaims, accessToken: string): Promise<User> {
    let { email, name, preferredUsername } = claims;
    if (!this.find(claims.iss, claims.sub) && !email) {
      // Only at account creation, only to fill the gaps; errors yield null.
      const info = await this.userinfo(accessToken, claims.sub);
      email = info?.email;
      name ??= info?.name;
      preferredUsername ??= info?.preferredUsername;
    }
    const derivedName = name ?? preferredUsername ?? email;

    return this.db.transaction((tx) => {
      tx.insert(users)
        .values({
          // UUIDv4 (not v7): record ids are v7, so a user id can never collide with a record id.
          id: randomUUID(),
          oidcIssuer: claims.iss,
          oidcSubject: claims.sub,
          email: email ?? null,
          displayName: derivedName ?? 'User',
          createdAt: Date.now(),
        })
        .onConflictDoNothing({ target: [users.oidcIssuer, users.oidcSubject] })
        .run();
      const row = tx
        .select()
        .from(users)
        .where(and(eq(users.oidcIssuer, claims.iss), eq(users.oidcSubject, claims.sub)))
        .get() as User;
      const patch: Partial<Pick<User, 'email' | 'displayName'>> = {};
      if (email && email !== row.email) patch.email = email;
      // A real name wins; the preferred_username/email fallback only replaces the placeholder,
      // so a name filled from userinfo at creation is not overwritten by a leaner token.
      if (name && name !== row.displayName) patch.displayName = name;
      else if (!name && row.displayName === 'User' && derivedName) patch.displayName = derivedName;
      if (Object.keys(patch).length === 0) return row;
      return tx.update(users).set(patch).where(eq(users.id, row.id)).returning().get();
    });
  }

  /** Case-insensitive email match, id and display name only. */
  findByEmail(email: string, limit: number): { id: string; displayName: string }[] {
    return this.db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`)
      .limit(limit)
      .all();
  }

  /**
   * Hard-deletes the user, their records and every share in either direction (categories cascade),
   * then their photo folder. A failed folder removal is left for the startup sweep.
   */
  async deleteAccount(userId: string): Promise<void> {
    this.db.transaction((tx) => {
      tx.delete(records).where(eq(records.ownerId, userId)).run();
      tx.delete(shares).where(or(eq(shares.ownerId, userId), eq(shares.recipientId, userId))).run();
      tx.delete(users).where(eq(users.id, userId)).run();
    });
    await this.photos
      .removeOwner(userId)
      .catch((e: unknown) => this.logger.warn(`photo folder removal failed: ${(e as Error).name}`));
  }
}
