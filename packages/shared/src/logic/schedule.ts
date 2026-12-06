import type { Schedule } from '../schemas/common';

const DAY_MS = 86_400_000;

function parseTime(time: string): [number, number] {
  const [h, m] = time.split(':');
  return [Number(h), Number(m)];
}

/** Calendar-day number of a local date, independent of DST. */
function dayNumber(y: number, m: number, d: number): number {
  return Math.round(Date.UTC(y, m, d) / DAY_MS);
}

function parseLocalDate(s: string): [number, number, number] {
  const [y, m, d] = s.split('-');
  return [Number(y), Number(m) - 1, Number(d)];
}

/** ISO weekday: 1 = Monday ... 7 = Sunday. */
function isoWeekday(d: Date): number {
  return d.getDay() || 7;
}

/**
 * Slot candidates in ascending order, starting a bit before `around`, so that the
 * first slot >= around and the last slot < around are both guaranteed to be included.
 * Slots are built from local calendar fields, so DST keeps the wall-clock time.
 */
function* slotsFrom(schedule: Schedule, around: Date, direction: 1 | -1): Generator<Date> {
  const [hh, mm] = parseTime(schedule.time);
  const y = around.getFullYear();
  const m = around.getMonth();
  const d = around.getDate();
  if (schedule.type === 'weekly') {
    for (let i = 0; ; i++) {
      const slot = new Date(y, m, d + direction * i, hh, mm);
      if (isoWeekday(slot) === schedule.weekday) yield slot;
    }
  } else {
    const [ay, am, ad] = parseLocalDate(schedule.anchorDate);
    const diff = dayNumber(y, m, d) - dayNumber(ay, am, ad);
    const k0 = Math.floor(diff / schedule.n);
    for (let i = 0; ; i++) {
      const k = k0 + direction * i + (direction === 1 ? 0 : 1);
      yield new Date(ay, am, ad + k * schedule.n, hh, mm);
    }
  }
}

/** First slot at or after `from` (local time zone of the runtime). */
export function slotAtOrAfter(schedule: Schedule, from: Date): Date {
  for (const slot of slotsFrom(schedule, from, 1)) {
    if (slot.getTime() >= from.getTime()) return slot;
  }
  throw new Error('unreachable');
}

/** Latest slot strictly before `at`. */
export function slotBefore(schedule: Schedule, at: Date): Date | null {
  for (const slot of slotsFrom(schedule, at, -1)) {
    if (slot.getTime() < at.getTime()) return slot;
  }
  return null;
}

/** The `count` first slots at or after `from`. */
export function nextSlots(schedule: Schedule, from: Date, count: number): Date[] {
  const out: Date[] = [];
  let cursor = from;
  while (out.length < count) {
    const slot = slotAtOrAfter(schedule, cursor);
    out.push(slot);
    cursor = new Date(slot.getTime() + 1);
  }
  return out;
}
