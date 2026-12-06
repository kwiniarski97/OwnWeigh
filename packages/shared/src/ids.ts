import { v5, v7 } from 'uuid';
import type { MeasurementKey } from './constants';

/** Fixed namespace for built-in measurement type ids. Never change it. */
export const MEASUREMENT_TYPE_NAMESPACE = 'a31c47b1-680c-4e30-8db0-7467c1b968ea';

/** New record id: UUIDv7, time-ordered. */
export function newId(): string {
  return v7();
}

/** Deterministic id (UUIDv5) so offline devices never create duplicate built-in types. */
export function builtinMeasurementTypeId(ownerId: string, key: MeasurementKey): string {
  return v5(`${ownerId}:${key}`, MEASUREMENT_TYPE_NAMESPACE);
}
