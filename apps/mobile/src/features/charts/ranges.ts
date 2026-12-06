export const RANGES = ['1M', '3M', '6M', 'ALL'] as const;
export type Range = (typeof RANGES)[number];

const MONTHS: Record<Exclude<Range, 'ALL'>, number> = { '1M': 1, '3M': 3, '6M': 6 };

/** Start of the range in epoch ms (calendar months back, clamped to the month's end), or null for ALL. */
export function rangeStart(range: Range, now: number): number | null {
  if (range === 'ALL') return null;
  const d = new Date(now);
  const target = new Date(d.getFullYear(), d.getMonth() - MONTHS[range], 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  target.setHours(d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  return target.getTime();
}
