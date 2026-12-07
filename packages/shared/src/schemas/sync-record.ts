import { z } from 'zod';
import { version } from 'uuid';
import { builtinMeasurementTypeId } from '../ids';
import { CATEGORY_OF, ENTITIES } from '../constants';
import type { Category, EntityName } from '../constants';
import { epochMs, uuid } from './common';
import { ENTITY_SCHEMAS } from './entities';

const live = <const E extends EntityName>(entity: E) => ({
  entity: z.literal(entity),
  deletedAt: z.null(),
});

const isV7 = (id: string): boolean => version(id) === 7;

const liveRecordBase = z.discriminatedUnion('entity', [
  ENTITY_SCHEMAS.profile.extend(live('profile')),
  ENTITY_SCHEMAS.weight_entries.extend(live('weight_entries')),
  ENTITY_SCHEMAS.measurement_types.extend(live('measurement_types')),
  ENTITY_SCHEMAS.measurement_sessions.extend(live('measurement_sessions')),
  ENTITY_SCHEMAS.measurement_entries.extend(live('measurement_entries')),
  ENTITY_SCHEMAS.medications.extend(live('medications')),
  ENTITY_SCHEMAS.dose_changes.extend(live('dose_changes')),
  ENTITY_SCHEMAS.shots.extend(live('shots')),
  ENTITY_SCHEMAS.checkins.extend(live('checkins')),
  ENTITY_SCHEMAS.side_effects.extend(live('side_effects')),
  ENTITY_SCHEMAS.photos.extend(live('photos')),
  ENTITY_SCHEMAS.reminder_rules.extend(live('reminder_rules')),
]);

/**
 * Id rules (stateless, so another user cannot squat an id): the profile id is the owner id,
 * built-in measurement types use the deterministic id, everything else is a UUIDv7.
 */
export const liveRecordSchema = liveRecordBase.superRefine((r, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: 'custom', message, path: ['id'] });
  if (r.entity === 'profile') {
    if (r.id !== r.ownerId) bad('profile id must equal ownerId');
  } else if (r.entity === 'measurement_types' && r.key !== null) {
    if (r.id !== builtinMeasurementTypeId(r.ownerId, r.key))
      bad('built-in type id must be deterministic');
  } else if (!isV7(r.id)) {
    bad('id must be a UUIDv7');
  }
});

/** Tombstone: identity and timestamps only, never health fields. */
export const tombstoneSchema = z
  .strictObject({
    entity: z.enum(ENTITIES),
    id: uuid,
    ownerId: uuid,
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMs,
  })
  .superRefine((t, ctx) => {
    // Profiles and built-in types have fixed ids and are never deleted (deletes win, so it would be permanent).
    if (t.entity === 'profile')
      ctx.addIssue({ code: 'custom', message: 'profile cannot be deleted', path: ['entity'] });
    else if (!isV7(t.id))
      ctx.addIssue({ code: 'custom', message: 'id must be a UUIDv7', path: ['id'] });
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
