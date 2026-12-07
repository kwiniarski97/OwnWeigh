import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, softDeleteOwn } from '../src/db/repo';
import { weightEntries } from '../src/db/schema';
import { buildExportJson, buildExportZip } from '../src/export/build';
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
    expect(doc.schemaVersion).toBe(1);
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

describe('buildExportZip', () => {
  it('unzips to 11 files', () => {
    const files = unzipSync(buildExportZip(buildExportJson(seed(), alice, NOW)));
    expect(Object.keys(files).sort()).toEqual(
      [
        'checkins.csv',
        'dose_changes.csv',
        'export.json',
        'measurement_entries.csv',
        'measurement_types.csv',
        'medications.csv',
        'profile.csv',
        'reminder_rules.csv',
        'shots.csv',
        'side_effects.csv',
        'weight_entries.csv',
      ].sort(),
    );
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
    expect((JSON.parse(strFromU8(files['export.json'])) as { app: string }).app).toBe(
      'ownweigh',
    );
  });
});
