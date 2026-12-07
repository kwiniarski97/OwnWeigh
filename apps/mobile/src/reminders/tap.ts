import { and, eq, isNull } from 'drizzle-orm';
import { medications, type AppDb } from '../db/schema';

/**
 * Whether a tapped reminder may open its screen: only while signed in, only for a local route, and a shot
 * reminder only for a medication of the current account (a tap left over from another account is ignored).
 */
export function shouldHandleTap(
  data: { url?: unknown; medicationId?: unknown },
  signedIn: boolean,
  ownsMedication: (id: string) => boolean,
): boolean {
  if (!signedIn) return false;
  const { url, medicationId } = data;
  if (typeof url !== 'string' || !url.startsWith('/')) return false;
  if (url.startsWith('/log/shot')) {
    return typeof medicationId === 'string' && ownsMedication(medicationId);
  }
  return true;
}

/** True when `id` is a live medication owned by `me` in `db` (the screen a shot reminder opens needs it). */
export function ownsMedicationIn(db: AppDb, me: string): (id: string) => boolean {
  return (id) =>
    db
      .select({ id: medications.id })
      .from(medications)
      .where(
        and(eq(medications.id, id), eq(medications.ownerId, me), isNull(medications.deletedAt)),
      )
      .limit(1)
      .all().length > 0;
}
