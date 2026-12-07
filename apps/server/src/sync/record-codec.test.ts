import { builtinMeasurementTypeId, type EntityName, newId, syncRecordSchema, type SyncRecord } from '@ow/shared';
import { describe, expect, it } from 'vitest';
import { fromRow, toRow } from './record-codec';

const owner = newId();
const base = (id = newId()) => ({ id, ownerId: owner, createdAt: 1000, updatedAt: 2000, deletedAt: null });
const sched = { type: 'weekly', weekday: 7, time: '18:00' } as const;

const live: Record<EntityName, Record<string, unknown>> = {
  profile: { ...base(owner), entity: 'profile', heightCm: 180, startWeightKg: 100, startDate: '2026-01-01', goalWeightKg: 80 },
  weight_entries: { ...base(), entity: 'weight_entries', measuredAt: 5, weightKg: 87.3, note: 'n' },
  measurement_types: { ...base(builtinMeasurementTypeId(owner, 'waist')), entity: 'measurement_types', key: 'waist', customName: null, sortOrder: 1, archived: false },
  measurement_sessions: { ...base(), entity: 'measurement_sessions', measuredAt: 5 },
  measurement_entries: { ...base(), entity: 'measurement_entries', sessionId: newId(), typeId: newId(), valueCm: 90 },
  medications: { ...base(), entity: 'medications', name: 'M', schedule: sched, active: true, startedOn: '2026-01-01' },
  dose_changes: { ...base(), entity: 'dose_changes', medicationId: newId(), doseMg: 2.5, effectiveFrom: 5 },
  shots: { ...base(), entity: 'shots', medicationId: newId(), takenAt: 5, doseMg: 2.5, site: 'arm_left', note: null },
  checkins: { ...base(), entity: 'checkins', at: 5, mood: 3, note: null },
  side_effects: { ...base(), entity: 'side_effects', checkinId: newId(), tag: 'nausea', customName: null, severity: 2 },
  photos: { ...base(), entity: 'photos', takenAt: 5, pose: 'front', sessionId: newId(), width: 3, height: 4 },
  reminder_rules: { ...base(), entity: 'reminder_rules', kind: 'weigh_in', schedule: sched, enabled: true },
};

describe('record codec', () => {
  for (const [entity, raw] of Object.entries(live)) {
    it(`round-trips a live ${entity}`, () => {
      const rec = syncRecordSchema.parse(raw);
      const row = toRow(rec);
      expect(row).toMatchObject({ id: rec.id, entity, ownerId: owner, createdAt: 1000, updatedAt: 2000, deletedAt: null });
      const data = JSON.parse(row.data as string) as Record<string, unknown>;
      for (const k of ['entity', 'id', 'ownerId', 'createdAt', 'updatedAt', 'deletedAt']) expect(data).not.toHaveProperty(k);
      const back = fromRow({ ...row, rev: 7 });
      expect(back).toEqual(rec);
      expect(syncRecordSchema.safeParse(back).success).toBe(true);
    });
  }

  it('round-trips a tombstone with data NULL and the category kept', () => {
    const rec: SyncRecord = syncRecordSchema.parse({ entity: 'weight_entries', id: newId(), ownerId: owner, createdAt: 1, updatedAt: 3, deletedAt: 3 });
    const row = toRow(rec);
    expect(row.data).toBeNull();
    expect(row.category).toBe('weight');
    expect(row.deletedAt).toBe(3);
    const back = fromRow({ ...row, rev: 9 });
    expect(back).toStrictEqual({ entity: 'weight_entries', id: rec.id, ownerId: owner, createdAt: 1, updatedAt: 3, deletedAt: 3 });
    expect(syncRecordSchema.safeParse(back).success).toBe(true);
  });

  it('fromRow does not re-validate stored rows (never throws a ZodError)', () => {
    const row = { id: newId(), entity: 'weight_entries', ownerId: owner, category: 'weight', createdAt: 1, updatedAt: 2, deletedAt: null, rev: 1, data: JSON.stringify({ weightKg: 'junk', extra: 1 }) } as const;
    expect(() => fromRow(row)).not.toThrow();
    expect(fromRow(row)).toMatchObject({ entity: 'weight_entries', id: row.id, deletedAt: null, weightKg: 'junk' });
    const tomb = fromRow({ ...row, data: null, deletedAt: 5 });
    expect(Object.keys(tomb).sort()).toEqual(['createdAt', 'deletedAt', 'entity', 'id', 'ownerId', 'updatedAt']);
  });

  it('reminder_rules have a null category', () => {
    expect(toRow(syncRecordSchema.parse(live.reminder_rules)).category).toBeNull();
  });
});
