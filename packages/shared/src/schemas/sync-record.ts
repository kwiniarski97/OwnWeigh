import { z } from 'zod';
import { CATEGORY_OF, ENTITIES } from '../constants';
import type { Category, EntityName } from '../constants';
import { epochMs, uuid } from './common';
import { ENTITY_SCHEMAS } from './entities';

const live = <const E extends EntityName>(entity: E) => ({
  entity: z.literal(entity),
  deletedAt: z.null(),
});

export const liveRecordSchema = z.discriminatedUnion('entity', [
  ENTITY_SCHEMAS.profile.extend(live('profile')),
  ENTITY_SCHEMAS.weight_entries.extend(live('weight_entries')),
  ENTITY_SCHEMAS.measurement_types.extend(live('measurement_types')),
  ENTITY_SCHEMAS.measurement_entries.extend(live('measurement_entries')),
  ENTITY_SCHEMAS.medications.extend(live('medications')),
  ENTITY_SCHEMAS.dose_changes.extend(live('dose_changes')),
  ENTITY_SCHEMAS.shots.extend(live('shots')),
  ENTITY_SCHEMAS.checkins.extend(live('checkins')),
  ENTITY_SCHEMAS.side_effects.extend(live('side_effects')),
  ENTITY_SCHEMAS.reminder_rules.extend(live('reminder_rules')),
]);

/** Tombstone: identity and timestamps only, never health fields. */
export const tombstoneSchema = z.strictObject({
  entity: z.enum(ENTITIES),
  id: uuid,
  ownerId: uuid,
  createdAt: epochMs,
  updatedAt: epochMs,
  deletedAt: epochMs,
});

export const syncRecordSchema = z.union([liveRecordSchema, tombstoneSchema]);

export type LiveRecord = z.infer<typeof liveRecordSchema>;
export type Tombstone = z.infer<typeof tombstoneSchema>;
export type SyncRecord = z.infer<typeof syncRecordSchema>;
export type LiveRecordOf<E extends EntityName> = Extract<LiveRecord, { entity: E }>;

export function isTombstone(r: SyncRecord): r is Tombstone {
  return r.deletedAt !== null;
}

export function categoryOf(r: SyncRecord): Category | null {
  return CATEGORY_OF[r.entity];
}
