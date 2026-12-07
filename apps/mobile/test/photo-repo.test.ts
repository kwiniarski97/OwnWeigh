import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { applyIncoming, insertOwn } from '../src/db/repo';
import { photos } from '../src/db/schema';
import {
  commitStagedPhotos,
  commitWithWrite,
  deletePhoto,
  deletePhotoGroup,
  discardStagedPhotos,
  getOwnPhotoGroup,
  savePhotos,
  updatePhotoGroup,
} from '../src/features/photos/photo-repo';
import { makeMemoryPhotoFs } from './helpers/photo-fs';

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

const np = (pose: 'front' | 'side' | 'back' | null = null) => ({
  id: newId(),
  pose,
  width: 1500,
  height: 2000,
});
const row = (db: ReturnType<typeof makeTestDb>, id: string) =>
  db.select().from(photos).where(eq(photos.id, id)).get();

describe('photo repo', () => {
  it('savePhotos inserts pending standalone photos sharing takenAt', () => {
    const db = makeTestDb();
    const a = np('front');
    const b = np();
    savePhotos(db, me, [a, b], 5000, 10);
    for (const p of [a, b]) {
      expect(row(db, p.id)).toMatchObject({
        ownerId: me,
        takenAt: 5000,
        sessionId: null,
        pose: p.pose,
        fileState: 'pending',
        dirty: 1,
        deletedAt: null,
      });
    }
    expect(() => savePhotos(db, me, [], 5000, 10)).toThrow();
    const group = getOwnPhotoGroup(db, me, a.id);
    expect(group?.takenAt).toBe(5000);
    expect(group?.photos.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('group edit changes poses and time, adds and removes', () => {
    const db = makeTestDb();
    const a = np();
    const b = np('back');
    const c = np();
    savePhotos(db, me, [a, b, c], 5000, 10);
    savePhotos(db, me, [np()], 7000, 10); // another group, untouched
    const added = np('side');
    const res = updatePhotoGroup(
      db,
      me,
      b.id,
      { takenAt: 6000, poses: { [a.id]: 'front' }, removePhotoIds: [c.id], addPhotos: [added] },
      20,
    );
    expect(res.removedPhotoIds).toEqual([c.id]);
    expect(row(db, a.id)).toMatchObject({ pose: 'front', takenAt: 6000, updatedAt: 20 });
    expect(row(db, b.id)).toMatchObject({ pose: 'back', takenAt: 6000 });
    expect(row(db, c.id)?.deletedAt).toBe(20);
    expect(row(db, added.id)).toMatchObject({ pose: 'side', takenAt: 6000, sessionId: null });
    expect(getOwnPhotoGroup(db, me, a.id)?.photos).toHaveLength(3);
    expect(getOwnPhotoGroup(db, me, a.id)?.takenAt).toBe(6000);
  });

  it('group edit removing every photo throws', () => {
    const db = makeTestDb();
    const a = np();
    const b = np();
    savePhotos(db, me, [a, b], 5000, 10);
    expect(() =>
      updatePhotoGroup(
        db,
        me,
        a.id,
        { takenAt: 5000, poses: {}, removePhotoIds: [a.id, b.id], addPhotos: [] },
        20,
      ),
    ).toThrow();
    expect(row(db, a.id)?.deletedAt).toBeNull();
    expect(row(db, b.id)?.deletedAt).toBeNull();
  });

  it('deletePhotoGroup soft-deletes all and returns ids', () => {
    const db = makeTestDb();
    const a = np();
    const b = np();
    const other = np();
    savePhotos(db, me, [a, b], 5000, 10);
    savePhotos(db, me, [other], 5001, 10);
    const attached = insertOwn(db, 'photos', { ...fields(me, newId()), takenAt: 5000 }, 10);
    const res = deletePhotoGroup(db, me, a.id, 30);
    expect(res.removedPhotoIds.sort()).toEqual([a.id, b.id].sort());
    expect(row(db, a.id)?.deletedAt).toBe(30);
    expect(row(db, b.id)?.deletedAt).toBe(30);
    expect(row(db, other.id)?.deletedAt).toBeNull();
    expect(row(db, attached.id)?.deletedAt).toBeNull();
  });

  it('commitStagedPhotos moves files from staging to own', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('staging', 'x', new Uint8Array([1]));
    fs.write('staging', 'y', new Uint8Array([2]));
    fs.write('staging', 'z', new Uint8Array([3]));
    commitStagedPhotos(fs, ['x', 'y']);
    expect(fs.list('own').sort()).toEqual(['x', 'y']);
    expect(fs.list('staging')).toEqual(['z']);
    discardStagedPhotos(fs, ['z', 'missing']);
    expect(fs.list('staging')).toEqual([]);
    expect(fs.list('own').sort()).toEqual(['x', 'y']);
  });

  it('commitWithWrite moves files back to staging when the write throws', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('staging', 'x', new Uint8Array([1]));
    fs.write('staging', 'y', new Uint8Array([2]));
    let sawOwn: string[] = [];
    expect(() =>
      commitWithWrite(fs, ['x', 'y'], () => {
        sawOwn = fs.list('own').sort();
        throw new Error('db');
      }),
    ).toThrow('db');
    expect(sawOwn).toEqual(['x', 'y']);
    expect(fs.list('staging').sort()).toEqual(['x', 'y']);
    expect(fs.list('own')).toEqual([]);
    expect(commitWithWrite(fs, ['x'], () => 7)).toBe(7);
    expect(fs.list('own')).toEqual(['x']);
  });

  it('commitWithWrite undoes a half-done move and skips the write', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('staging', 'x', new Uint8Array([1]));
    const write = vi.fn<() => void>();
    expect(() => commitWithWrite(fs, ['x', 'gone'], write)).toThrow();
    expect(write).not.toHaveBeenCalled();
    expect(fs.list('staging')).toEqual(['x']);
    expect(fs.list('own')).toEqual([]);
  });

  it("other people's photos are not editable or deletable", () => {
    const db = makeTestDb();
    const theirs = insertOwn(makeTestDb(), 'photos', fields(other), 10);
    applyIncoming(db, [theirs]);
    expect(getOwnPhotoGroup(db, me, theirs.id)).toBeNull();
    expect(() =>
      updatePhotoGroup(
        db,
        me,
        theirs.id,
        { takenAt: 1000, poses: { [theirs.id]: 'front' }, removePhotoIds: [], addPhotos: [] },
        20,
      ),
    ).toThrow();
    expect(() => deletePhotoGroup(db, me, theirs.id, 20)).toThrow();
    expect(row(db, theirs.id)).toMatchObject({ pose: null, deletedAt: null });
  });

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
