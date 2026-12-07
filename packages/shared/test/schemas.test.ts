import { describe, expect, it } from 'vitest';
import {
  ENTITIES,
  ENTITY_SCHEMAS,
  builtinMeasurementTypeId,
  CATEGORY_OF,
  categoryOf,
  uuid,
  hhmm,
  isTombstone,
  liveRecordSchema,
  localDate,
  newId,
  profileSchema,
  scheduleSchema,
  syncRecordSchema,
  tombstoneSchema,
  weightEntrySchema,
  photoSchema,
  measurementSessionSchema,
  measurementEntrySchema,
  ErrorCode,
} from '../src/index';
import type { EntityName, LiveRecordOf, SyncRecord } from '../src/index';

const owner = newId();
const base = () => ({ id: newId(), ownerId: owner, createdAt: 1000, updatedAt: 2000 });
const weekly = { type: 'weekly', weekday: 7, time: '18:00' };

const fields: Record<EntityName, () => Record<string, unknown>> = {
  profile: () => ({
    id: owner,
    ownerId: owner,
    createdAt: 1000,
    updatedAt: 2000,
    heightCm: 180,
    startWeightKg: 100,
    startDate: '2026-01-05',
    goalWeightKg: 85,
  }),
  weight_entries: () => ({ ...base(), measuredAt: 5000, weightKg: 99.5, note: null }),
  measurement_types: () => ({
    ...base(),
    id: builtinMeasurementTypeId(owner, 'waist'),
    key: 'waist',
    customName: null,
    sortOrder: 0,
    archived: false,
  }),
  measurement_sessions: () => ({ ...base(), measuredAt: 5000 }),
  measurement_entries: () => ({ ...base(), sessionId: newId(), typeId: newId(), valueCm: 90 }),
  medications: () => ({
    ...base(),
    name: 'Mounjaro',
    schedule: weekly,
    active: true,
    startedOn: '2026-01-05',
  }),
  dose_changes: () => ({ ...base(), medicationId: newId(), doseMg: 2.5, effectiveFrom: 5000 }),
  shots: () => ({
    ...base(),
    medicationId: newId(),
    takenAt: 5000,
    doseMg: 2.5,
    site: 'thigh_left',
    note: 'ok',
  }),
  checkins: () => ({ ...base(), at: 5000, mood: 3, note: null }),
  side_effects: () => ({
    ...base(),
    checkinId: newId(),
    tag: 'nausea',
    customName: null,
    severity: 2,
  }),
  photos: () => ({
    ...base(),
    takenAt: 5000,
    pose: 'front',
    sessionId: newId(),
    width: 1500,
    height: 2000,
  }),
  reminder_rules: () => ({
    ...base(),
    kind: 'weigh_in',
    schedule: { type: 'every_n_days', n: 3, anchorDate: '2026-01-05', time: '07:30' },
    enabled: true,
  }),
};
const live = (e: EntityName, over: Record<string, unknown> = {}) => ({
  ...fields[e](),
  entity: e,
  deletedAt: null,
  ...over,
});

describe('entity schemas', () => {
  it.each(ENTITIES)('parses a valid %s (entity schema, live and sync)', (e) => {
    expect(ENTITY_SCHEMAS[e].safeParse(fields[e]()).success).toBe(true);
    expect(liveRecordSchema.safeParse(live(e)).success).toBe(true);
    expect(syncRecordSchema.safeParse(live(e)).success).toBe(true);
  });

  it('accepts builtin measurement type id', () => {
    const id = builtinMeasurementTypeId(owner, 'waist');
    expect(
      ENTITY_SCHEMAS.measurement_types.safeParse({ ...fields.measurement_types(), id }).success,
    ).toBe(true);
  });

  it('rejects profile with id !== ownerId, also via syncRecordSchema', () => {
    const bad = { ...fields.profile(), id: newId() };
    expect(profileSchema.safeParse(bad).success).toBe(false);
    expect(liveRecordSchema.safeParse(live('profile', { id: bad.id })).success).toBe(false);
    expect(syncRecordSchema.safeParse(live('profile', { id: bad.id })).success).toBe(false);
  });

  it('rejects weightKg 401', () => {
    expect(weightEntrySchema.safeParse({ ...fields.weight_entries(), weightKg: 401 }).success).toBe(
      false,
    );
    expect(syncRecordSchema.safeParse(live('weight_entries', { weightKg: 401 })).success).toBe(
      false,
    );
  });

  it('measurement_types needs exactly one of key/customName', () => {
    for (const over of [
      { key: 'waist', customName: 'Calf' },
      { key: null, customName: null },
    ]) {
      expect(syncRecordSchema.safeParse(live('measurement_types', over)).success).toBe(false);
    }
    expect(
      syncRecordSchema.safeParse(
        live('measurement_types', { id: newId(), key: null, customName: 'Calf' }),
      ).success,
    ).toBe(true);
  });

  it('side_effects customName required iff tag custom', () => {
    expect(
      syncRecordSchema.safeParse(live('side_effects', { tag: 'custom', customName: null })).success,
    ).toBe(false);
    expect(
      syncRecordSchema.safeParse(live('side_effects', { tag: 'custom', customName: 'Itch' }))
        .success,
    ).toBe(true);
    expect(
      syncRecordSchema.safeParse(live('side_effects', { tag: 'nausea', customName: 'x' })).success,
    ).toBe(false);
  });

  it('rejects bad schedules and formats', () => {
    expect(scheduleSchema.safeParse({ type: 'weekly', weekday: 0, time: '18:00' }).success).toBe(
      false,
    );
    expect(scheduleSchema.safeParse({ type: 'weekly', weekday: 8, time: '18:00' }).success).toBe(
      false,
    );
    expect(scheduleSchema.safeParse({ type: 'weekly', weekday: 1, time: '24:00' }).success).toBe(
      false,
    );
    expect(hhmm.safeParse('24:00').success).toBe(false);
    expect(hhmm.safeParse('23:59').success).toBe(true);
    expect(localDate.safeParse('2026-02-30').success).toBe(false);
    expect(localDate.safeParse('2026-02-28').success).toBe(true);
    expect(localDate.safeParse('2024-02-29').success).toBe(true);
    expect(localDate.safeParse('2026-13-01').success).toBe(false);
    expect(syncRecordSchema.safeParse(live('profile', { startDate: '2026-02-30' })).success).toBe(
      false,
    );
  });

  it('strips unknown keys on live records', () => {
    const r = liveRecordSchema.parse(live('checkins', { extra: 1 }));
    expect('extra' in r).toBe(false);
  });
});

describe('sync records', () => {
  const tomb = (over: Record<string, unknown> = {}) => ({
    entity: 'weight_entries',
    ...base(),
    deletedAt: 3000,
    ...over,
  });

  it('parses a tombstone', () => {
    expect(tombstoneSchema.safeParse(tomb()).success).toBe(true);
    expect(syncRecordSchema.safeParse(tomb()).success).toBe(true);
  });

  it('rejects a tombstone carrying weightKg', () => {
    expect(tombstoneSchema.safeParse(tomb({ weightKg: 80 })).success).toBe(false);
    expect(syncRecordSchema.safeParse(tomb({ weightKg: 80 })).success).toBe(false);
  });

  it('rejects a live record with deletedAt 123', () => {
    expect(syncRecordSchema.safeParse(live('weight_entries', { deletedAt: 123 })).success).toBe(
      false,
    );
  });

  it('isTombstone narrows', () => {
    const t: SyncRecord = syncRecordSchema.parse(tomb());
    const l: SyncRecord = syncRecordSchema.parse(live('weight_entries'));
    expect(isTombstone(t)).toBe(true);
    expect(isTombstone(l)).toBe(false);
    if (isTombstone(t)) expect(t.deletedAt).toBe(3000);
    if (!isTombstone(l)) {
      const w: LiveRecordOf<'weight_entries'> | undefined =
        l.entity === 'weight_entries' ? l : undefined;
      expect(w?.weightKg).toBe(99.5);
    }
  });

  it('categoryOf', () => {
    expect(categoryOf(syncRecordSchema.parse(live('shots')))).toBe('medication');
    expect(categoryOf(syncRecordSchema.parse(live('reminder_rules')))).toBeNull();
    expect(categoryOf(syncRecordSchema.parse(tomb({ entity: 'checkins' })))).toBe('notes');
  });
});

describe('hardening gaps', () => {
  const tomb = (over: Record<string, unknown> = {}) => ({
    entity: 'weight_entries',
    ...base(),
    deletedAt: 3000,
    ...over,
  });
  it('rejects tombstones with missing or unknown entity', () => {
    const noEntity: Record<string, unknown> = tomb();
    delete noEntity.entity;
    expect(syncRecordSchema.safeParse(noEntity).success).toBe(false);
    expect(syncRecordSchema.safeParse(tomb({ entity: 'nope' })).success).toBe(false);
  });
  it('rejects out-of-range values', () => {
    expect(
      syncRecordSchema.safeParse(live('weight_entries', { note: 'x'.repeat(2001) })).success,
    ).toBe(false);
    expect(
      syncRecordSchema.safeParse(live('weight_entries', { note: 'x'.repeat(2000) })).success,
    ).toBe(true);
    expect(syncRecordSchema.safeParse(live('side_effects', { severity: 4 })).success).toBe(false);
    expect(syncRecordSchema.safeParse(live('checkins', { mood: 0 })).success).toBe(false);
  });
  it.each(ENTITIES)('categoryOf maps %s per CATEGORY_OF', (e) => {
    expect(categoryOf(syncRecordSchema.parse(live(e)))).toBe(CATEGORY_OF[e]);
    if (e !== 'profile') {
      expect(categoryOf(syncRecordSchema.parse(tomb({ entity: e })))).toBe(CATEGORY_OF[e]);
    }
  });
  it('uuid must be lowercase', () => {
    const id = newId();
    expect(uuid.safeParse(id).success).toBe(true);
    expect(uuid.safeParse(id.toUpperCase()).success).toBe(false);
  });
});

describe('id rules', () => {
  const v4 = '3f0c1f1e-5b0e-4c7e-9a52-0e6f1c2b7d11';
  const tomb = (over: Record<string, unknown> = {}) => ({
    entity: 'weight_entries',
    ...base(),
    deletedAt: 3000,
    ...over,
  });
  const ok = (x: unknown) => syncRecordSchema.safeParse(x).success;

  it('live profile id must equal ownerId (v4 owner ok)', () => {
    expect(ok(live('profile', { id: v4, ownerId: v4 }))).toBe(true);
    expect(ok(live('profile', { id: newId() }))).toBe(false);
  });

  it('built-in measurement types need the deterministic id', () => {
    expect(ok(live('measurement_types'))).toBe(true);
    expect(ok(live('measurement_types', { id: newId() }))).toBe(false);
    expect(ok(live('measurement_types', { id: builtinMeasurementTypeId(owner, 'hips') }))).toBe(
      false,
    );
    expect(ok(live('measurement_types', { id: builtinMeasurementTypeId(newId(), 'waist') }))).toBe(
      false,
    );
  });

  it('custom measurement types need a v7 id', () => {
    const custom = { key: null, customName: 'Calf' };
    expect(ok(live('measurement_types', { ...custom, id: newId() }))).toBe(true);
    expect(ok(live('measurement_types', { ...custom, id: v4 }))).toBe(false);
    expect(ok(live('measurement_types', { ...custom, id: owner }))).toBe(true);
    expect(
      ok(live('measurement_types', { ...custom, id: builtinMeasurementTypeId(owner, 'waist') })),
    ).toBe(false);
  });

  it('other live records need a v7 id', () => {
    for (const e of ENTITIES) {
      if (e === 'profile' || e === 'measurement_types') continue;
      expect(ok(live(e))).toBe(true);
      expect(ok(live(e, { id: v4 }))).toBe(false);
      expect(ok(live(e, { id: owner }))).toBe(true);
    }
    expect(ok(live('weight_entries', { id: owner.replace(/^(.{14})7/, '$14') }))).toBe(false);
  });

  it('tombstones need a v7 id and cannot target profile', () => {
    expect(ok(tomb())).toBe(true);
    expect(ok(tomb({ id: v4 }))).toBe(false);
    expect(ok(tomb({ entity: 'profile', id: owner }))).toBe(false);
    expect(
      ok(tomb({ entity: 'measurement_types', id: builtinMeasurementTypeId(owner, 'waist') })),
    ).toBe(false);
    expect(ok(tomb({ entity: 'measurement_types' }))).toBe(true);
    expect(tombstoneSchema.safeParse(tomb({ entity: 'profile', id: owner })).success).toBe(false);
  });
});

describe('photos and measurement sessions', () => {
  const ok = (x: unknown) => syncRecordSchema.safeParse(x).success;

  it('photo record: valid with pose null and sessionId null', () => {
    expect(photoSchema.safeParse({ ...fields.photos(), pose: null, sessionId: null }).success).toBe(
      true,
    );
    expect(ok(live('photos', { pose: null, sessionId: null }))).toBe(true);
  });

  it("photo record: rejects width 0, height 4001, pose 'top', non-integer width", () => {
    for (const over of [{ width: 0 }, { height: 4001 }, { pose: 'top' }, { width: 1.5 }]) {
      expect(photoSchema.safeParse({ ...fields.photos(), ...over }).success).toBe(false);
      expect(ok(live('photos', over))).toBe(false);
    }
    expect(ok(live('photos', { width: 1, height: 4000 }))).toBe(true);
  });

  it('photo tombstone: accepted with no health fields; rejected with takenAt present', () => {
    const t = { entity: 'photos', ...base(), deletedAt: 3000 };
    expect(tombstoneSchema.safeParse(t).success).toBe(true);
    expect(ok(t)).toBe(true);
    expect(tombstoneSchema.safeParse({ ...t, takenAt: 5000 }).success).toBe(false);
    expect(ok({ ...t, takenAt: 5000 })).toBe(false);
  });

  it('measurement session record: valid; measurement entry requires sessionId and rejects measuredAt', () => {
    expect(measurementSessionSchema.safeParse(fields.measurement_sessions()).success).toBe(true);
    expect(ok(live('measurement_sessions'))).toBe(true);
    const noSession: Record<string, unknown> = fields.measurement_entries();
    delete noSession.sessionId;
    expect(measurementEntrySchema.safeParse(noSession).success).toBe(false);
    expect(ok({ ...noSession, entity: 'measurement_entries', deletedAt: null })).toBe(false);
    const parsed = liveRecordSchema.parse(live('measurement_entries', { measuredAt: 5000 }));
    expect('measuredAt' in parsed).toBe(false);
  });

  it('CATEGORY_OF maps measurement_sessions to measurements and photos to photos', () => {
    expect(CATEGORY_OF.measurement_sessions).toBe('measurements');
    expect(CATEGORY_OF.photos).toBe('photos');
  });

  it('ErrorCode accepts PHOTO_NOT_FOUND and UNSUPPORTED_MEDIA', () => {
    expect(ErrorCode.safeParse('PHOTO_NOT_FOUND').success).toBe(true);
    expect(ErrorCode.safeParse('UNSUPPORTED_MEDIA').success).toBe(true);
  });
});
