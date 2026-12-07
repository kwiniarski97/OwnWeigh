export type ShotSlotKey = {
  ownerId: string;
  medicationId: string;
  slotMs: number;
  /** Id of the latest live shot of this medication, null when none. */
  lastShotId: string | null;
};

/**
 * True when a shot was just logged (or synced in) that satisfied the slot the badge was counting
 * toward: same person and medication, the latest shot changed to a non-null different one, and the
 * next slot moved later. False on first mount, on a person switch, and when the slot moves without a
 * new shot (schedule edit, medication change, a missed slot rolling forward).
 */
export function shotSatisfied(prev: ShotSlotKey | null, next: ShotSlotKey | null): boolean {
  if (!prev || !next) return false;
  return (
    prev.ownerId === next.ownerId &&
    prev.medicationId === next.medicationId &&
    next.slotMs > prev.slotMs &&
    next.lastShotId !== null &&
    next.lastShotId !== prev.lastShotId
  );
}
