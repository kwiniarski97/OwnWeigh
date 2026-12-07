import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { applyIncoming, insertOwn } from '../src/db/repo';
import { photos } from '../src/db/schema';
import { deletePhoto } from '../src/features/photos/photo-repo';

const me = newId();
const other = newId();
const fields = (ownerId: string, sessionId: string | null = null) => ({
  ownerId,
  takenAt: 1000,
  pose: null,
  sessionId,
  width: 1500,
  height: 2000,
});

describe('photo repo', () => {
  it('deletePhoto soft-deletes one own photo, standalone or attached', () => {
    const db = makeTestDb();
    const a = insertOwn(db, 'photos', fields(me), 10);
    const b = insertOwn(db, 'photos', fields(me, newId()), 10);
    const keep = insertOwn(db, 'photos', fields(me), 10);
    deletePhoto(db, me, a.id, 50);
    deletePhoto(db, me, b.id, 60);
    const row = (id: string) => db.select().from(photos).where(eq(photos.id, id)).get()!;
    expect(row(a.id).deletedAt).toBe(50);
    expect(row(a.id).dirty).toBe(1);
    expect(row(b.id).deletedAt).toBe(60);
    expect(row(keep.id).deletedAt).toBeNull();
  });

  it("deletePhoto refuses other people's photos and unknown ids", () => {
    const db = makeTestDb();
    const theirs = insertOwn(makeTestDb(), 'photos', fields(other), 10);
    applyIncoming(db, [theirs]);
    expect(() => deletePhoto(db, me, theirs.id, 50)).toThrow();
    expect(() => deletePhoto(db, me, newId(), 50)).toThrow();
    expect(db.select().from(photos).where(eq(photos.id, theirs.id)).get()!.deletedAt).toBeNull();
  });
});
