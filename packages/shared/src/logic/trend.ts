import { compareDoseChanges } from './shots';

export type Point = { t: number; v: number };

const DAY_MS = 86_400_000;

/** Time-aware exponential moving average: the trend closes half the gap to a new value per half-life. */
export function emaTrend(points: Point[], halfLifeDays = 7): Point[] {
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const out: Point[] = [];
  for (const p of sorted) {
    const prev = out[out.length - 1];
    if (!prev) {
      out.push({ t: p.t, v: p.v });
      continue;
    }
    const a = 1 - 2 ** (-(p.t - prev.t) / DAY_MS / halfLifeDays);
    out.push({ t: p.t, v: prev.v + a * (p.v - prev.v) });
  }
  return out;
}

/** Loss from the start weight: in kg, or in percent of the start weight. */
export function relativeSeries(points: Point[], startKg: number, mode: 'kg' | 'pct'): Point[] {
  if (mode === 'pct' && startKg <= 0) return [];
  return points.map((p) => ({
    t: p.t,
    v: mode === 'kg' ? startKg - p.v : ((startKg - p.v) / startKg) * 100,
  }));
}

/** Step series over [from, to]: the dose in effect at `from`, then a point at each change inside the range. */
export function doseSteps(
  changes: { id: string; doseMg: number; effectiveFrom: number }[],
  from: number,
  to: number,
): Point[] {
  const sorted = [...changes].sort(compareDoseChanges);
  const out: Point[] = [];
  const atFrom = sorted.filter((c) => c.effectiveFrom <= from).pop();
  if (atFrom) out.push({ t: from, v: atFrom.doseMg });
  for (const c of sorted) {
    if (c.effectiveFrom > from && c.effectiveFrom <= to)
      out.push({ t: c.effectiveFrom, v: c.doseMg });
  }
  return out;
}

/** Monday 00:00 local of the week containing `at`. */
function weekStartOf(at: number): number {
  const d = new Date(at);
  const sinceMonday = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday).getTime();
}

/** Side effects per ISO week (Monday start, local time), oldest week first. */
export function sideEffectsByWeek(
  items: { at: number; severity: 1 | 2 | 3 }[],
): { weekStart: number; count: number; maxSeverity: number }[] {
  const weeks = new Map<number, { weekStart: number; count: number; maxSeverity: number }>();
  for (const it of items) {
    const ws = weekStartOf(it.at);
    const w = weeks.get(ws) ?? { weekStart: ws, count: 0, maxSeverity: 0 };
    w.count += 1;
    w.maxSeverity = Math.max(w.maxSeverity, it.severity);
    weeks.set(ws, w);
  }
  return [...weeks.values()].sort((a, b) => a.weekStart - b.weekStart);
}
