import { z } from 'zod';
import { MEASUREMENT_KEYS, PHOTO_POSES, SIDE_EFFECT_TAGS, SITES } from '../constants';
import type { EntityName } from '../constants';
import { baseFields, epochMs, localDate, scheduleSchema, uuid } from './common';

const note = z.string().max(2000).nullable();
const weightKg = z.number().min(20).max(400);
const doseMg = z.number().gt(0).max(1000);

/** Field shapes (without base fields), reused by the sync-record union. */
export const profileFields = {
  heightCm: z.number().min(50).max(260),
  startWeightKg: weightKg,
  startDate: localDate,
  goalWeightKg: weightKg,
};
export const weightEntryFields = { measuredAt: epochMs, weightKg, note };
export const measurementTypeFields = {
  key: z.enum(MEASUREMENT_KEYS).nullable(),
  customName: z.string().min(1).max(60).nullable(),
  sortOrder: z.int(),
  archived: z.boolean(),
};
export const measurementSessionFields = { measuredAt: epochMs };
export const measurementEntryFields = {
  sessionId: uuid,
  typeId: uuid,
  valueCm: z.number().gt(0).max(300),
};
export const medicationFields = {
  name: z.string().min(1).max(80),
  schedule: scheduleSchema,
  active: z.boolean(),
  startedOn: localDate,
};
export const doseChangeFields = { medicationId: uuid, doseMg, effectiveFrom: epochMs };
export const shotFields = {
  medicationId: uuid,
  takenAt: epochMs,
  doseMg,
  site: z.enum(SITES),
  note,
};
export const checkinFields = { at: epochMs, mood: z.int().min(1).max(5), note };
export const sideEffectFields = {
  checkinId: uuid,
  tag: z.enum(SIDE_EFFECT_TAGS),
  customName: z.string().min(1).max(60).nullable(),
  severity: z.union([z.literal(1), z.literal(2), z.literal(3)]),
};
const photoSide = z.int().min(1).max(4000);
export const photoFields = {
  takenAt: epochMs,
  pose: z.enum(PHOTO_POSES).nullable(),
  sessionId: uuid.nullable(),
  width: photoSide,
  height: photoSide,
};
export const reminderRuleFields = {
  kind: z.enum(['measurement', 'weigh_in']),
  schedule: scheduleSchema,
  enabled: z.boolean(),
};

export const profileSchema = z
  .object({ ...baseFields, ...profileFields })
  .refine((p) => p.id === p.ownerId, { message: 'profile id must equal ownerId', path: ['id'] });
export const weightEntrySchema = z.object({ ...baseFields, ...weightEntryFields });
export const measurementTypeSchema = z
  .object({ ...baseFields, ...measurementTypeFields })
  .refine((m) => (m.key === null) !== (m.customName === null), {
    message: 'exactly one of key and customName must be set',
    path: ['key'],
  });
export const measurementSessionSchema = z.object({ ...baseFields, ...measurementSessionFields });
export const measurementEntrySchema = z.object({ ...baseFields, ...measurementEntryFields });
export const medicationSchema = z.object({ ...baseFields, ...medicationFields });
export const doseChangeSchema = z.object({ ...baseFields, ...doseChangeFields });
export const shotSchema = z.object({ ...baseFields, ...shotFields });
export const checkinSchema = z.object({ ...baseFields, ...checkinFields });
export const sideEffectSchema = z
  .object({ ...baseFields, ...sideEffectFields })
  .refine((s) => (s.tag === 'custom') === (s.customName !== null), {
    message: 'customName is required iff tag is custom',
    path: ['customName'],
  });
export const photoSchema = z.object({ ...baseFields, ...photoFields });
export const reminderRuleSchema = z.object({ ...baseFields, ...reminderRuleFields });

export const ENTITY_SCHEMAS = {
  profile: profileSchema,
  weight_entries: weightEntrySchema,
  measurement_types: measurementTypeSchema,
  measurement_sessions: measurementSessionSchema,
  measurement_entries: measurementEntrySchema,
  medications: medicationSchema,
  dose_changes: doseChangeSchema,
  shots: shotSchema,
  checkins: checkinSchema,
  side_effects: sideEffectSchema,
  photos: photoSchema,
  reminder_rules: reminderRuleSchema,
} satisfies Record<EntityName, z.ZodType>;

export type Profile = z.infer<typeof profileSchema>;
export type WeightEntry = z.infer<typeof weightEntrySchema>;
export type MeasurementType = z.infer<typeof measurementTypeSchema>;
export type MeasurementSession = z.infer<typeof measurementSessionSchema>;
export type MeasurementEntry = z.infer<typeof measurementEntrySchema>;
export type Medication = z.infer<typeof medicationSchema>;
export type DoseChange = z.infer<typeof doseChangeSchema>;
export type Shot = z.infer<typeof shotSchema>;
export type Checkin = z.infer<typeof checkinSchema>;
export type SideEffect = z.infer<typeof sideEffectSchema>;
export type Photo = z.infer<typeof photoSchema>;
export type ReminderRule = z.infer<typeof reminderRuleSchema>;
