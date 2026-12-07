import { SITES, type Site } from '../constants';
import type { Schedule } from '../schemas/common';
import { nextSlots, slotAtOrAfter, slotBefore } from './schedule';

export const SHOT_EARLY_WINDOW_MS = 48 * 3600_000;
export const FOLLOW_UP_DELAY_MS = 4 * 3600_000;

function slotAfter(schedule: Schedule, slot: Date): Date {
  return slotAtOrAfter(schedule, new Date(slot.getTime() + 1));
}

/**
 * Start of the window in which a shot counts for `slot`: slot - early(slot), where
 * early(slot) = min(48h, (next(slot) - slot) / 2). The clamp keeps windows of short schedules
 * (every 1-2 days) from reaching past the previous slot; weekly schedules keep the full 48h.
 */
function windowStart(schedule: Schedule, slot: Date): number {
  const gap = slotAfter(schedule, slot).getTime() - slot.getTime();
  return slot.getTime() - Math.min(SHOT_EARLY_WINDOW_MS, gap / 2);
}

/** A shot counts for `slot` if windowStart(slot) <= takenAt < windowStart(nextSlot). */
export function slotSatisfied(
  schedule: Schedule,
  slot: Date,
  shots: { takenAt: number }[],
): boolean {
  const from = windowStart(schedule, slot);
  const to = windowStart(schedule, slotAfter(schedule, slot));
  return shots.some((s) => s.takenAt >= from && s.takenAt < to);
}

export type ShotStatus =
  { state: 'upcoming'; slot: Date } | { state: 'overdue'; slot: Date } | { state: 'none' };

function startOfLocalDate(s: string): Date {
  const [y, m, d] = s.split('-');
  return new Date(Number(y), Number(m) - 1, Number(d));
}

export function shotStatus(
  med: { schedule: Schedule; startedOn: string; active: boolean },
  shots: { takenAt: number }[],
  now: Date,
): ShotStatus {
  if (!med.active) return { state: 'none' };
  const start = startOfLocalDate(med.startedOn);

  const latest = slotBefore(med.schedule, new Date(now.getTime() + 1));
  if (
    latest &&
    latest.getTime() >= start.getTime() &&
    !slotSatisfied(med.schedule, latest, shots)
  ) {
    const next = slotAfter(med.schedule, latest);
    if (now.getTime() < windowStart(med.schedule, next)) {
      return { state: 'overdue', slot: latest };
    }
  }

  const from = new Date(Math.max(now.getTime() + 1, start.getTime()));
  let cursor = from;
  for (;;) {
    const [slot] = nextSlots(med.schedule, cursor, 1);
    if (!slotSatisfied(med.schedule, slot!, shots)) return { state: 'upcoming', slot: slot! };
    cursor = new Date(slot!.getTime() + 1);
  }
}

/** Next injection site in rotation order (wraps). */
export function nextSite(last: Site | null): Site {
  if (last === null) return SITES[0];
  return SITES[(SITES.indexOf(last) + 1) % SITES.length]!;
}

/** Dose-change order used everywhere: (effectiveFrom, id). On a tie the higher id (UUIDv7: created later) is later. */
export function compareDoseChanges(
  a: { id: string; effectiveFrom: number },
  b: { id: string; effectiveFrom: number },
): number {
  if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom - b.effectiveFrom;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Dose of the latest non-deleted change with effectiveFrom <= now. */
export function currentDose(
  changes: { id: string; doseMg: number; effectiveFrom: number; deletedAt?: number | null }[],
  now: number,
): number | null {
  let best: { id: string; doseMg: number; effectiveFrom: number } | null = null;
  for (const c of changes) {
    if (c.deletedAt != null || c.effectiveFrom > now) continue;
    if (!best || compareDoseChanges(c, best) > 0) best = c;
  }
  return best ? best.doseMg : null;
}
