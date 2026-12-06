import { SITES, type Site } from '../constants';
import type { Schedule } from '../schemas/common';
import { nextSlots, slotAtOrAfter, slotBefore } from './schedule';

export const SHOT_EARLY_WINDOW_MS = 48 * 3600_000;
export const FOLLOW_UP_DELAY_MS = 4 * 3600_000;

function slotAfter(schedule: Schedule, slot: Date): Date {
  return slotAtOrAfter(schedule, new Date(slot.getTime() + 1));
}

/** A shot counts for `slot` if slot - 48h <= takenAt < nextSlot - 48h. */
export function slotSatisfied(
  schedule: Schedule,
  slot: Date,
  shots: { takenAt: number }[],
): boolean {
  const from = slot.getTime() - SHOT_EARLY_WINDOW_MS;
  const to = slotAfter(schedule, slot).getTime() - SHOT_EARLY_WINDOW_MS;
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
    if (now.getTime() < next.getTime() - SHOT_EARLY_WINDOW_MS) {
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

/** Dose of the latest non-deleted change with effectiveFrom <= now. */
export function currentDose(
  changes: { doseMg: number; effectiveFrom: number; deletedAt?: number | null }[],
  now: number,
): number | null {
  let best: { doseMg: number; effectiveFrom: number } | null = null;
  for (const c of changes) {
    if (c.deletedAt != null || c.effectiveFrom > now) continue;
    if (!best || c.effectiveFrom > best.effectiveFrom) best = c;
  }
  return best ? best.doseMg : null;
}
