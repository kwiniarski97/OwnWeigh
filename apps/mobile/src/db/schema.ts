import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { Schedule } from '@wr/shared';

/** Columns every synced table carries. `id` is a UUIDv7, or deterministic for profile / built-in types. */
const base = () => ({
  id: text().primaryKey(),
  ownerId: text().notNull(),
  createdAt: integer().notNull(),
  updatedAt: integer().notNull(),
  /** Set only on a local tombstone that still has to be pushed. */
  deletedAt: integer(),
  dirty: integer().notNull().default(0),
  /** Server rejection code; the row is quarantined (dirty = 0) until the user edits it. */
  syncError: text(),
});

const bool = (name?: string) =>
  name ? integer(name, { mode: 'boolean' }) : integer({ mode: 'boolean' });

export const profile = sqliteTable(
  'profile',
  {
    ...base(),
    heightCm: real().notNull(),
    startWeightKg: real().notNull(),
    startDate: text().notNull(),
    goalWeightKg: real().notNull(),
  },
  (t) => [index('profile_owner_idx').on(t.ownerId)],
);

export const weightEntries = sqliteTable(
  'weight_entries',
  {
    ...base(),
    measuredAt: integer().notNull(),
    weightKg: real().notNull(),
    note: text(),
  },
  (t) => [
    index('weight_entries_owner_idx').on(t.ownerId),
    index('weight_entries_owner_measured_idx').on(t.ownerId, t.measuredAt),
  ],
);

export const measurementTypes = sqliteTable(
  'measurement_types',
  {
    ...base(),
    key: text(),
    customName: text(),
    sortOrder: integer().notNull(),
    archived: bool().notNull(),
  },
  (t) => [index('measurement_types_owner_idx').on(t.ownerId)],
);

export const measurementEntries = sqliteTable(
  'measurement_entries',
  {
    ...base(),
    typeId: text().notNull(),
    measuredAt: integer().notNull(),
    valueCm: real().notNull(),
  },
  (t) => [
    index('measurement_entries_owner_idx').on(t.ownerId),
    index('measurement_entries_owner_measured_idx').on(t.ownerId, t.measuredAt),
  ],
);

export const medications = sqliteTable(
  'medications',
  {
    ...base(),
    name: text().notNull(),
    schedule: text({ mode: 'json' }).$type<Schedule>().notNull(),
    active: bool().notNull(),
    startedOn: text().notNull(),
  },
  (t) => [index('medications_owner_idx').on(t.ownerId)],
);

export const doseChanges = sqliteTable(
  'dose_changes',
  {
    ...base(),
    medicationId: text().notNull(),
    doseMg: real().notNull(),
    effectiveFrom: integer().notNull(),
  },
  (t) => [index('dose_changes_owner_idx').on(t.ownerId)],
);

export const shots = sqliteTable(
  'shots',
  {
    ...base(),
    medicationId: text().notNull(),
    takenAt: integer().notNull(),
    doseMg: real().notNull(),
    site: text().notNull(),
    note: text(),
  },
  (t) => [
    index('shots_owner_idx').on(t.ownerId),
    index('shots_owner_taken_idx').on(t.ownerId, t.takenAt),
  ],
);

export const checkins = sqliteTable(
  'checkins',
  {
    ...base(),
    at: integer().notNull(),
    mood: integer().notNull(),
    note: text(),
  },
  (t) => [
    index('checkins_owner_idx').on(t.ownerId),
    index('checkins_owner_at_idx').on(t.ownerId, t.at),
  ],
);

export const sideEffects = sqliteTable(
  'side_effects',
  {
    ...base(),
    checkinId: text().notNull(),
    tag: text().notNull(),
    customName: text(),
    severity: integer().notNull(),
  },
  (t) => [index('side_effects_owner_idx').on(t.ownerId)],
);

export const reminderRules = sqliteTable(
  'reminder_rules',
  {
    ...base(),
    kind: text().notNull(),
    schedule: text({ mode: 'json' }).$type<Schedule>().notNull(),
    enabled: bool().notNull(),
  },
  (t) => [index('reminder_rules_owner_idx').on(t.ownerId)],
);

/** cursor, lastSyncedAt, seenMilestones. */
export const kv = sqliteTable('kv', {
  key: text().primaryKey(),
  value: text().notNull(),
});

export const TABLES = {
  profile,
  weight_entries: weightEntries,
  measurement_types: measurementTypes,
  measurement_entries: measurementEntries,
  medications,
  dose_changes: doseChanges,
  shots,
  checkins,
  side_effects: sideEffects,
  reminder_rules: reminderRules,
} as const;

export const schema = {
  profile,
  weightEntries,
  measurementTypes,
  measurementEntries,
  medications,
  doseChanges,
  shots,
  checkins,
  sideEffects,
  reminderRules,
  kv,
};

export type AppDb = BaseSQLiteDatabase<'sync', unknown, typeof schema>;
