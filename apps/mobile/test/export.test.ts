import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8, Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, softDeleteOwn } from '../src/db/repo';
import { eq } from 'drizzle-orm';
import { weightEntries, photos } from '../src/db/schema';
import {
  buildExportJson,
  writeExportZip,
  missingOwnPhotoCount,
  CSV_COLUMNS,
} from '../src/export/build';
import { toCsv } from '../src/export/csv';

const alice = newId();
const bob = newId();
const NOW = Date.UTC(2026, 11, 7, 10, 0, 0);

function seed() {
  const db = makeTestDb();
  insertOwn(
    db,
    'profile',
    { ownerId: alice, heightCm: 170, startWeightKg: 90, startDate: '2026-01-01', goalWeightKg: 75 },
    1000,
  );
  insertOwn(
    db,
    'weight_entries',
    { ownerId: alice, measuredAt: 5000, weightKg: 89.5, note: '=HYPERLINK("x")' },
    2000,
  );
  // Bob's shared row stored in Alice's DB
  insertOwn(
    db,
    'weight_entries',
    { ownerId: bob, measuredAt: 6000, weightKg: 70, note: null },
    2000,
  );
  insertOwn(
    db,
    'medications',
    {
      ownerId: alice,
      name: 'Lek',
      schedule: { type: 'weekly', weekday: 7, time: '18:00' },
      active: true,
      startedOn: '2026-01-01',
    },
    2000,
  );
  return db;
}

describe('buildExportJson', () => {
  it('contains only own rows', () => {
    const doc = buildExportJson(seed(), alice, NOW);
    expect(doc.app).toBe('ownweigh');
    expect(doc.schemaVersion).toBe(2);
    expect(doc.exportedAt).toBe(new Date(NOW).toISOString());
    expect(doc.weightEntries).toHaveLength(1);
    expect(doc.weightEntries[0]).toMatchObject({
      weightKg: 89.5,
      measuredAt: 5000,
      measuredAtIso: new Date(5000).toISOString(),
    });
    expect(JSON.stringify(doc)).not.toContain(bob);
    expect(doc.profile).toMatchObject({ heightCm: 170 });
  });

  it('excludes deleted rows and sync bookkeeping', () => {
    const db = seed();
    const id = db
      .select()
      .from(weightEntries)
      .all()
      .find((r) => r.ownerId === alice)!.id;
    softDeleteOwn(db, 'weight_entries', id, 3000);
    const doc = buildExportJson(db, alice, NOW);
    expect(doc.weightEntries).toHaveLength(0);
    const med = doc.medications[0];
    expect(med).not.toHaveProperty('dirty');
    expect(med).not.toHaveProperty('syncError');
    expect(med).not.toHaveProperty('deletedAt');
  });

  it('profile is null when absent', () => {
    expect(buildExportJson(makeTestDb(), alice, NOW).profile).toBeNull();
  });
});

describe('toCsv', () => {
  it('quotes per RFC 4180, with BOM and CRLF', () => {
    const out = toCsv([{ a: 'a,"b"', b: 1 }], ['a', 'b']);
    expect(out).toBe('﻿a,b\r\n"a,""b""",1\r\n');
  });
  it('prefixes formula strings but not numbers or numeric strings', () => {
    const out = toCsv(
      [{ a: '=HYPERLINK("x")', b: -1.5, c: '-1,5', d: '@x', e: '+7', f: '-' }],
      ['a', 'b', 'c', 'd', 'e', 'f'],
    );
    const row = out.split('\r\n')[1];
    expect(row).toBe(`"'=HYPERLINK(""x"")",-1.5,"-1,5",'@x,+7,'-`);
  });
  it('prefixes strings starting with tab or CR', () => {
    const out = toCsv([{ a: '\tx', b: '\rx' }], ['a', 'b']);
    expect(out).toBe('\uFEFFa,b\r\n\'\tx,"\'\rx"\r\n');
  });
  it('null becomes empty and objects become JSON', () => {
    const out = toCsv([{ a: null, b: { kind: 'x' }, c: undefined }], ['a', 'b', 'c']);
    expect(out.split('\r\n')[1]).toBe(',"{""kind"":""x""}",');
  });
});

function zipOf(
  doc: ReturnType<typeof buildExportJson>,
  images: { id: string; read: () => Uint8Array }[],
) {
  const chunks: Uint8Array[] = [];
  let finals = 0;
  writeExportZip(doc, images, (c, final) => {
    chunks.push(c);
    if (final) finals++;
  });
  expect(finals).toBe(1);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

const JPG_A = new Uint8Array(2000).fill(7);
const JPG_B = new Uint8Array(500).map((_, i) => (i * 31) % 251);

function seedPhotos() {
  const db = seed();
  const sessionId = newId();
  insertOwn(db, 'measurement_sessions', { ownerId: alice, measuredAt: 7000 }, 2000, sessionId);
  insertOwn(db, 'measurement_sessions', { ownerId: bob, measuredAt: 7000 }, 2000);
  const a = newId();
  const b = newId();
  insertOwn(
    db,
    'photos',
    {
      ownerId: alice,
      takenAt: 7000,
      pose: 'front',
      sessionId,
      width: 300,
      height: 400,
    },
    2000,
    a,
  );
  insertOwn(
    db,
    'photos',
    {
      ownerId: alice,
      takenAt: 8000,
      pose: null,
      sessionId: null,
      width: 300,
      height: 400,
    },
    2000,
    b,
  );
  db.update(photos).set({ fileState: 'remote' }).where(eq(photos.id, b)).run();
  insertOwn(
    db,
    'photos',
    {
      ownerId: bob,
      takenAt: 9000,
      pose: null,
      sessionId: null,
      width: 300,
      height: 400,
    },
    2000,
  );
  return { db, a, b, sessionId };
}

describe('photos in the export', () => {
  it('json export has schemaVersion 2, measurementSessions and photos metadata', () => {
    const { db, a, sessionId } = seedPhotos();
    const doc = buildExportJson(db, alice, NOW);
    expect(doc.schemaVersion).toBe(2);
    expect(doc.measurementSessions).toHaveLength(1);
    expect(doc.measurementSessions[0]).toMatchObject({
      id: sessionId,
      measuredAt: 7000,
      measuredAtIso: new Date(7000).toISOString(),
    });
    expect(doc.photos).toHaveLength(2);
    expect(doc.photos.find((p) => p.id === a)).toMatchObject({
      pose: 'front',
      sessionId,
      width: 300,
      height: 400,
      takenAtIso: new Date(7000).toISOString(),
    });
    expect(doc.photos[0]).not.toHaveProperty('fileState');
  });

  it('only my own photos are exported', () => {
    const { db } = seedPhotos();
    const doc = buildExportJson(db, alice, NOW);
    expect(JSON.stringify(doc)).not.toContain(bob);
    expect(doc.photos.every((p) => p.ownerId === undefined)).toBe(true);
    expect(db.select().from(photos).all()).toHaveLength(3);
    expect(doc.photos).toHaveLength(2);
  });

  it('zip contains measurement_sessions.csv, photos.csv and each image under photos/', () => {
    const { db, a, b } = seedPhotos();
    const doc = buildExportJson(db, alice, NOW);
    const files = unzipSync(
      zipOf(doc, [
        { id: a, read: () => JPG_A },
        { id: b, read: () => JPG_B },
      ]),
    );
    expect(Object.keys(files).sort()).toEqual(
      [
        'checkins.csv',
        'dose_changes.csv',
        'export.json',
        'measurement_entries.csv',
        'measurement_sessions.csv',
        'measurement_types.csv',
        'medications.csv',
        'photos.csv',
        `photos/${a}.jpg`,
        `photos/${b}.jpg`,
        'profile.csv',
        'reminder_rules.csv',
        'shots.csv',
        'side_effects.csv',
        'weight_entries.csv',
      ].sort(),
    );
    expect(Array.from(files[`photos/${a}.jpg`])).toEqual(Array.from(JPG_A));
    expect(Array.from(files[`photos/${b}.jpg`])).toEqual(Array.from(JPG_B));
    const csv = strFromU8(files['photos.csv']).split('\r\n');
    expect(csv[0]).toBe(CSV_COLUMNS.photos.join(','));
    expect(CSV_COLUMNS.photos).toContain('file');
    expect(csv.find((l) => l.startsWith(a))).toContain(`photos/${a}.jpg`);
    expect(strFromU8(files['measurement_sessions.csv'])).toContain('7000');
    expect(
      (JSON.parse(strFromU8(files['export.json'])) as { schemaVersion: number }).schemaVersion,
    ).toBe(2);
  });

  it('images are stored uncompressed', () => {
    const { db, a } = seedPhotos();
    const bytes = zipOf(buildExportJson(db, alice, NOW), [{ id: a, read: () => JPG_A }]);
    const methods: Record<string, number> = {};
    const un = new Unzip((f) => {
      methods[f.name] = f.compression;
    });
    un.register(UnzipInflate);
    un.register(UnzipPassThrough);
    un.push(bytes, true);
    expect(methods[`photos/${a}.jpg`]).toBe(0);
    // stored: the raw bytes appear verbatim in the archive
    expect(bytes.filter((x) => x === 7).length).toBeGreaterThanOrEqual(JPG_A.length);
    expect(methods['export.json']).toBe(8);
  });

  it('missing image: photos.csv file column empty and no zip entry', () => {
    const { db, a, b } = seedPhotos();
    const files = unzipSync(zipOf(buildExportJson(db, alice, NOW), [{ id: a, read: () => JPG_A }]));
    expect(files[`photos/${b}.jpg`]).toBeUndefined();
    const cols = CSV_COLUMNS.photos;
    const row = strFromU8(files['photos.csv'])
      .split('\r\n')
      .find((l) => l.startsWith(b))!
      .split(',');
    expect(row[cols.indexOf('file')]).toBe('');
  });

  it('counts my photos whose file is only on the server', () => {
    const { db } = seedPhotos();
    expect(missingOwnPhotoCount(db, alice)).toBe(1);
    expect(missingOwnPhotoCount(db, bob)).toBe(0);
  });
});

describe('writeExportZip', () => {
  it('unzips to 13 files with the csv headers', () => {
    const files = unzipSync(zipOf(buildExportJson(seed(), alice, NOW), []));
    expect(Object.keys(files)).toHaveLength(13);
    expect(Array.from(files['weight_entries.csv'].slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csv = strFromU8(files['weight_entries.csv']);
    expect(csv.split('\r\n')[0]).toBe(
      'id,measuredAt,measuredAtIso,weightKg,note,createdAt,createdAtIso,updatedAt,updatedAtIso',
    );
    expect(strFromU8(files['measurement_entries.csv']).split('\r\n')[0]).toBe(
      'id,sessionId,typeId,valueCm,createdAt,createdAtIso,updatedAt,updatedAtIso',
    );
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toContain(bob);
  });
});
