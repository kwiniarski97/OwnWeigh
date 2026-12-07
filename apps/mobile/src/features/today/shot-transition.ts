export type ShotSlotKey = { ownerId: string; medicationId: string; slotMs: number };

/**
 * True when the slot the badge was counting toward has just been satisfied: same person, same
 * medication, and the next slot is later than before. False on first mount, on a person switch,
 * and while the slot is unchanged (a slot that merely passes only turns overdue).
 */
export function shotSatisfied(prev: ShotSlotKey | null, next: ShotSlotKey | null): boolean {
  if (!prev || !next) return false;
  return (
    prev.ownerId === next.ownerId &&
    prev.medicationId === next.medicationId &&
    next.slotMs > prev.slotMs
  );
}
