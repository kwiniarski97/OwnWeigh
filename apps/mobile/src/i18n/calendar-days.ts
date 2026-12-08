const DAY_MS = 86_400_000;

/** Local calendar days from `then` to `now` (0 on the same day, never negative); DST-safe. */
export function calendarDaysBetween(then: number, now: number): number {
  const a = new Date(then);
  const b = new Date(now);
  return Math.max(
    0,
    Math.round(
      (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
        Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
        DAY_MS,
    ),
  );
}
