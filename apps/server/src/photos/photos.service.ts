import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { AppException } from '../common/errors';
import type { AppDb } from '../db/database';
import { DB } from '../db/db.module';
import { records, shareCategories, shares, users } from '../db/schema';
import type { User } from '../users/users.service';
import { PhotoStore } from './photo-store';

/** JPEG: starts with `FF D8 FF` (SOI + marker) and ends with `FF D9` (EOI). */
export function isJpeg(bytes: Buffer): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  );
}

const notFound = () => new AppException('PHOTO_NOT_FOUND', 404);

@Injectable()
export class PhotosService implements OnApplicationBootstrap {
  private readonly logger = new Logger('PhotosService');

  constructor(
    @Inject(DB) private readonly db: AppDb,
    private readonly store: PhotoStore,
  ) {}

  /** Startup sweep: drops files of unknown owners, missing or deleted records, and leftover temp files. */
  async onApplicationBootstrap(): Promise<void> {
    const ownerIds = new Set(
      this.db
        .select({ id: users.id })
        .from(users)
        .all()
        .map((u) => u.id),
    );
    const live = new Set(
      this.db
        .select({ id: records.id, ownerId: records.ownerId })
        .from(records)
        .where(and(eq(records.entity, 'photos'), isNull(records.deletedAt)))
        .all()
        .map((r) => `${r.ownerId}/${r.id}`),
    );
    try {
      await this.store.sweep(
        (ownerId, id) => live.has(`${ownerId}/${id}`),
        (ownerId) => ownerIds.has(ownerId),
      );
    } catch (e) {
      this.logger.warn(`photo sweep failed: ${(e as Error).name}`);
    }
  }

  /** The live `photos` record with this id, or undefined. */
  private live(id: string) {
    return this.db
      .select({ ownerId: records.ownerId })
      .from(records)
      .where(and(eq(records.id, id), eq(records.entity, 'photos'), isNull(records.deletedAt)))
      .get();
  }

  private canSee(user: User, ownerId: string): boolean {
    if (ownerId === user.id) return true;
    return !!this.db
      .select({ id: shares.id })
      .from(shares)
      .innerJoin(shareCategories, eq(shareCategories.shareId, shares.id))
      .where(
        and(
          eq(shares.ownerId, ownerId),
          eq(shares.recipientId, user.id),
          isNull(shares.revokedAt),
          eq(shareCategories.category, 'photos'),
        ),
      )
      .get();
  }

  /** Owner of a live photo record only. `jpeg` says whether the request declared image/jpeg. */
  async upload(user: User, id: string, bytes: Buffer, jpeg = true): Promise<void> {
    const rec = this.live(id);
    if (!rec || rec.ownerId !== user.id) throw notFound();
    if (!jpeg || !isJpeg(bytes)) throw new AppException('UNSUPPORTED_MEDIA', 415);
    await this.store.write(user.id, id, bytes);
  }

  /** Owner, or recipient of an active share with `photos`; every other case is the same 404. */
  async download(user: User, id: string): Promise<Buffer> {
    const rec = this.live(id);
    if (!rec || !this.canSee(user, rec.ownerId)) throw notFound();
    const bytes = await this.store.read(rec.ownerId, id);
    if (!bytes) throw notFound();
    return bytes;
  }
}
