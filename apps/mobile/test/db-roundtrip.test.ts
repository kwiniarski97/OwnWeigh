import { describe, expect, it } from 'vitest';
import { ENTITIES, newId, syncRecordSchema } from '@ow/shared';
import type { EntityName, SyncRecord } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { applyIncoming, insertOwn, listDirty } from '../src/db/repo';
import { fromSyncRecord, toSyncRecord, type Row } from '../src/db/mapping';
import { TABLES } from '../src/db/schema';

const owner = newId();
const other = newId();
const weekly = { type: 'weekly', weekday: 7, time: '18:00' } as const;

const FIELDS: Record<EntityName, Record<string, unknown>> = {
  profile: { heightCm: 180.5, startWeightKg: 100.25, startDate: '2026-01-01', goalWeightKg: 80 },
  weight_entries: { measuredAt: 1000, weightKg: 90.5, note: 'n' },
  measurement_types: { key: null, customName: 'Calf', sortOrder: 2, archived: true },
  measurement_sessions: { measuredAt: 1000 },
  measurement_entries: { sessionId: newId(), typeId: newId(), valueCm: 33.5 },
  medications: { name: 'Med', schedule: weekly, active: true, startedOn: '2026-01-01' },
  dose_changes: { medicationId: newId(), doseMg: 2.5, effectiveFrom: 5 },
  shots: { medicationId: newId(), takenAt: 5, doseMg: 5, site: 'arm_left', note: null },
  checkins: { at: 7, mood: 4, note: null },
  side_effects: { checkinId: newId(), tag: 'custom', customName: 'x', severity: 2 },
  photos: { takenAt: 1000, pose: 'front', sessionId: newId(), width: 1500, height: 2000 },
  reminder_rules: {
    kind: 'weigh_in',
    schedule: { type: 'every_n_days', n: 3, anchorDate: '2026-02-01', time: '07:30' },
    enabled: false,
  },
};

const readBack = (db: ReturnType<typeof makeTestDb>, e: EntityName) =>
  db
    .select()
    .from(TABLES[e])
    .all()
    .map((r) => toSyncRecord(e, r as unknown as Row));

describe('entity round trip', () => {
  it.each(ENTITIES)(
    '%s: own insert -> listDirty equals input and passes the shared schema',
    (e) => {
      const db = makeTestDb();
      const rec = insertOwn(db, e, { ownerId: owner, ...FIELDS[e] }, 10);
      const [out] = listDirty(db);
      expect(syncRecordSchema.safeParse(out).success).toBe(true);
      expect(out).toEqual(rec);
    },
  );

  it.each(ENTITIES.filter((e) => e !== 'reminder_rules'))(
    '%s: incoming record from another owner is stored and read back equal',
    (e) => {
      const db = makeTestDb();
      const src = makeTestDb();
      const rec = insertOwn(src, e, { ownerId: other, ...FIELDS[e] }, 10);
      applyIncoming(db, [rec]);
      const [out] = readBack(db, e);
      expect(syncRecordSchema.safeParse(out).success).toBe(true);
      expect(out).toEqual(rec);
      expect(listDirty(db)).toHaveLength(0);
    },
  );

  it('photos round-trip without file_state', () => {
    const db = makeTestDb();
    const rec = insertOwn(db, 'photos', { ownerId: owner, ...FIELDS.photos } as never, 10);
    const row = db.select().from(TABLES.photos).all()[0] as unknown as Row;
    expect(row.fileState).toBe('pending');
    expect(toSyncRecord('photos', row)).not.toHaveProperty('fileState');
    expect(fromSyncRecord(rec).row).not.toHaveProperty('fileState');
  });

  it('applyIncoming upserts a medication with a JSON schedule over an existing row', () => {
    const db = makeTestDb();
    const src = makeTestDb();
    const rec = insertOwn(
      src,
      'medications',
      { ownerId: other, ...FIELDS.medications } as never,
      10,
    );
    applyIncoming(db, [rec]);
    const newer = {
      ...rec,
      updatedAt: 20,
      schedule: { type: 'every_n_days', n: 7, anchorDate: '2026-03-01', time: '09:00' },
    } as SyncRecord;
    applyIncoming(db, [newer]);
    const rows = readBack(db, 'medications');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(newer);
  });
});
