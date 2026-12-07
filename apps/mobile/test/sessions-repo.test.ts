import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import { measurementEntries, measurementSessions, photos } from '../src/db/schema';
import {
  countSessionPhotos,
  deleteMeasurementSession,
  getOwnSession,
  saveMeasurementSession,
  updateMeasurementSession,
  type NewPhoto,
} from '../src/features/measurements/sessions-repo';
import { listSessionPhotos } from '../src/features/photos/photo-repo';

const me = newId();
const other = newId();
type Db = ReturnType<typeof makeTestDb>;

function addType(db: Db, ownerId: string, name: string): string {
  return insertOwn(
    db,
    'measurement_types',
    { ownerId, key: null, customName: name, sortOrder: 0, archived: false },
    1,
  ).id;
}
const newPhoto = (pose: NewPhoto['pose'] = 'front'): NewPhoto => ({
  id: newId(),
  pose,
  width: 1500,
  height: 2000,
});
const sessionRow = (db: Db, id: string) =>
  db.select().from(measurementSessions).where(eq(measurementSessions.id, id)).get()!;
const entryRows = (db: Db, sessionId: string) =>
  db.select().from(measurementEntries).where(eq(measurementEntries.sessionId, sessionId)).all();
const photoRows = (db: Db, sessionId: string) =>
  db.select().from(photos).where(eq(photos.sessionId, sessionId)).all();

describe('sessions-repo', () => {
  it('save creates one session, one entry per value and attached photos at measuredAt', () => {
    const db = makeTestDb();
    const [waist, hips] = [addType(db, me, 'A'), addType(db, me, 'B')];
    const p = newPhoto();
    const id = saveMeasurementSession(
      db,
      me,
      [
        { typeId: waist, valueCm: 80 },
        { typeId: hips, valueCm: 100 },
      ],
      1234,
      [p],
      9,
    );
    expect(sessionRow(db, id)).toMatchObject({ ownerId: me, measuredAt: 1234, dirty: 1 });
    expect(db.select().from(measurementSessions).all()).toHaveLength(1);
    const entries = entryRows(db, id);
    expect(entries.map((e) => e.valueCm).sort()).toEqual([100, 80]);
    expect(entries.every((e) => e.ownerId === me)).toBe(true);
    expect(photoRows(db, id)).toEqual([
      expect.objectContaining({
        id: p.id,
        sessionId: id,
        takenAt: 1234,
        pose: 'front',
        width: 1500,
        height: 2000,
        fileState: 'pending',
        dirty: 1,
      }),
    ]);
  });

  it('save with no values throws', () => {
    const db = makeTestDb();
    expect(() => saveMeasurementSession(db, me, [], 1, [newPhoto()], 1)).toThrow('no values');
    expect(db.select().from(measurementSessions).all()).toHaveLength(0);
    expect(db.select().from(photos).all()).toHaveLength(0);
  });

  it('save refuses types that are not mine and writes nothing', () => {
    const db = makeTestDb();
    const theirs = addType(db, other, 'X');
    expect(() =>
      saveMeasurementSession(db, me, [{ typeId: theirs, valueCm: 5 }], 1, [], 1),
    ).toThrow();
    expect(db.select().from(measurementSessions).all()).toHaveLength(0);
  });

  it('save is atomic: one invalid value writes nothing', () => {
    const db = makeTestDb();
    const [a, b] = [addType(db, me, 'A'), addType(db, me, 'B')];
    expect(() =>
      saveMeasurementSession(
        db,
        me,
        [
          { typeId: a, valueCm: 90 },
          { typeId: b, valueCm: 301 },
        ],
        1,
        [newPhoto()],
        1,
      ),
    ).toThrow();
    expect(db.select().from(measurementSessions).all()).toHaveLength(0);
    expect(db.select().from(measurementEntries).all()).toHaveLength(0);
    expect(db.select().from(photos).all()).toHaveLength(0);
  });

  it('editing the time moves the session and its photos, and leaves entries untouched', () => {
    const db = makeTestDb();
    const waist = addType(db, me, 'A');
    const id = saveMeasurementSession(
      db,
      me,
      [{ typeId: waist, valueCm: 80 }],
      100,
      [newPhoto()],
      5,
    );
    db.update(measurementSessions).set({ dirty: 0 }).run();
    db.update(photos).set({ dirty: 0 }).run();
    db.update(measurementEntries).set({ dirty: 0 }).run();
    updateMeasurementSession(
      db,
      me,
      id,
      { values: [], measuredAt: 700, addPhotos: [], removePhotoIds: [] },
      9,
    );
    expect(sessionRow(db, id)).toMatchObject({ measuredAt: 700, updatedAt: 9, dirty: 1 });
    expect(photoRows(db, id)[0]).toMatchObject({ takenAt: 700, updatedAt: 9, dirty: 1 });
    expect(entryRows(db, id)[0]).toMatchObject({ valueCm: 80, updatedAt: 5, dirty: 0 });
  });

  it('edit updates changed values, clears null, inserts new types', () => {
    const db = makeTestDb();
    const [a, b, c] = [addType(db, me, 'A'), addType(db, me, 'B'), addType(db, me, 'C')];
    const id = saveMeasurementSession(
      db,
      me,
      [
        { typeId: a, valueCm: 80 },
        { typeId: b, valueCm: 90 },
      ],
      100,
      [],
      5,
    );
    updateMeasurementSession(
      db,
      me,
      id,
      {
        values: [
          { typeId: a, valueCm: 81 },
          { typeId: b, valueCm: null },
          { typeId: c, valueCm: 33 },
        ],
        measuredAt: 100,
        addPhotos: [],
        removePhotoIds: [],
      },
      9,
    );
    const live = entryRows(db, id).filter((e) => e.deletedAt === null);
    expect(live.map((e) => [e.typeId, e.valueCm]).sort()).toEqual(
      [
        [a, 81],
        [c, 33],
      ].sort(),
    );
    expect(entryRows(db, id).find((e) => e.typeId === b)?.deletedAt).toBe(9);
    expect(sessionRow(db, id).updatedAt).toBe(5);
  });

  it('edit adds and removes photos; removedPhotoIds lists them', () => {
    const db = makeTestDb();
    const a = addType(db, me, 'A');
    const [keep, drop] = [newPhoto('front'), newPhoto('side')];
    const id = saveMeasurementSession(db, me, [{ typeId: a, valueCm: 80 }], 100, [keep, drop], 5);
    const added = newPhoto('back');
    const result = updateMeasurementSession(
      db,
      me,
      id,
      { values: [], measuredAt: 100, addPhotos: [added], removePhotoIds: [drop.id] },
      9,
    );
    expect(result.removedPhotoIds).toEqual([drop.id]);
    expect(
      listSessionPhotos(db, id)
        .map((p) => p.id)
        .sort(),
    ).toEqual([keep.id, added.id].sort());
    expect(photoRows(db, id).find((p) => p.id === added.id)).toMatchObject({
      takenAt: 100,
      fileState: 'pending',
    });
    expect(photoRows(db, id).find((p) => p.id === drop.id)?.deletedAt).toBe(9);
    expect(countSessionPhotos(db, me, id)).toBe(2);
  });

  it('edit changes the pose of attached photos named in poses', () => {
    const db = makeTestDb();
    const a = addType(db, me, 'A');
    const [p1, p2] = [newPhoto('front'), newPhoto(null)];
    const id = saveMeasurementSession(db, me, [{ typeId: a, valueCm: 80 }], 100, [p1, p2], 5);
    updateMeasurementSession(
      db,
      me,
      id,
      {
        values: [],
        measuredAt: 200,
        addPhotos: [],
        removePhotoIds: [],
        poses: { [p1.id]: null, [p2.id]: 'back' },
      },
      9,
    );
    const byId = (pid: string) => photoRows(db, id).find((p) => p.id === pid);
    expect(byId(p1.id)).toMatchObject({ pose: null, takenAt: 200, updatedAt: 9 });
    expect(byId(p2.id)).toMatchObject({ pose: 'back', takenAt: 200 });
  });

  it("clearing every value throws 'no values' and changes nothing", () => {
    const db = makeTestDb();
    const a = addType(db, me, 'A');
    const id = saveMeasurementSession(db, me, [{ typeId: a, valueCm: 80 }], 100, [], 5);
    expect(() =>
      updateMeasurementSession(
        db,
        me,
        id,
        {
          values: [{ typeId: a, valueCm: null }],
          measuredAt: 200,
          addPhotos: [],
          removePhotoIds: [],
        },
        9,
      ),
    ).toThrow('no values');
    expect(entryRows(db, id)[0].deletedAt).toBeNull();
    expect(sessionRow(db, id).measuredAt).toBe(100);
  });

  it('delete takes entries and photos with it', () => {
    const db = makeTestDb();
    const a = addType(db, me, 'A');
    const p = newPhoto();
    const id = saveMeasurementSession(db, me, [{ typeId: a, valueCm: 80 }], 100, [p], 5);
    db.update(measurementEntries).set({ dirty: 0 }).run();
    expect(deleteMeasurementSession(db, me, id, 9)).toEqual({ removedPhotoIds: [p.id] });
    expect(sessionRow(db, id)).toMatchObject({ deletedAt: 9, dirty: 1 });
    expect(entryRows(db, id).every((e) => e.deletedAt === 9 && e.dirty === 1)).toBe(true);
    expect(photoRows(db, id).every((x) => x.deletedAt === 9 && x.dirty === 1)).toBe(true);
    expect(getOwnSession(db, me, id)).toBeNull();
    expect(countSessionPhotos(db, me, id)).toBe(0);
  });

  it("other people's sessions are not editable", () => {
    const db = makeTestDb();
    const src = makeTestDb();
    const t = addType(src, other, 'X');
    const id = saveMeasurementSession(src, other, [{ typeId: t, valueCm: 50 }], 100, [], 5);
    // Copy their rows into my db as if pulled through a share.
    for (const table of [measurementSessions, measurementEntries])
      for (const row of src.select().from(table).all())
        db.insert(table)
          .values({ ...row, dirty: 0 } as never)
          .run();
    expect(getOwnSession(db, me, id)).toBeNull();
    expect(() =>
      updateMeasurementSession(
        db,
        me,
        id,
        { values: [], measuredAt: 1, addPhotos: [], removePhotoIds: [] },
        9,
      ),
    ).toThrow();
    expect(() => deleteMeasurementSession(db, me, id, 9)).toThrow();
    expect(sessionRow(db, id).deletedAt).toBeNull();
  });

  it("delete leaves another person's photo that names my session alone", () => {
    const db = makeTestDb();
    const a = addType(db, me, 'A');
    const id = saveMeasurementSession(db, me, [{ typeId: a, valueCm: 80 }], 100, [], 5);
    const src = makeTestDb();
    const foreign = insertOwn(
      src,
      'photos',
      { ownerId: other, takenAt: 1, pose: null, sessionId: id, width: 10, height: 10 },
      1,
    );
    db.insert(photos)
      .values({ ...src.select().from(photos).get()!, dirty: 0 })
      .run();
    expect(deleteMeasurementSession(db, me, id, 9).removedPhotoIds).toEqual([]);
    expect(db.select().from(photos).where(eq(photos.id, foreign.id)).get()?.deletedAt).toBeNull();
  });

  it('getOwnSession returns my live session with live entries and photos', () => {
    const db = makeTestDb();
    const [a, b] = [addType(db, me, 'A'), addType(db, me, 'B')];
    const p = newPhoto();
    const id = saveMeasurementSession(
      db,
      me,
      [
        { typeId: a, valueCm: 80 },
        { typeId: b, valueCm: 90 },
      ],
      100,
      [p],
      5,
    );
    updateMeasurementSession(
      db,
      me,
      id,
      {
        values: [{ typeId: b, valueCm: null }],
        measuredAt: 100,
        addPhotos: [],
        removePhotoIds: [],
      },
      6,
    );
    const s = getOwnSession(db, me, id)!;
    expect(s.session.measuredAt).toBe(100);
    expect(s.entries.map((e) => e.typeId)).toEqual([a]);
    expect(s.photos.map((x) => x.id)).toEqual([p.id]);
  });
});
