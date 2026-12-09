import {
  doseSteps,
  relativeSeries,
  sideEffectsByWeek,
  type Point,
  type VisibilityEntry,
} from '@ow/shared';

type TypeRow = {
  id: string;
  ownerId: string;
  key: string | null;
  sortOrder: number;
  archived: boolean;
  deletedAt: number | null;
};

/** The owner's live, non-archived measurement types that have an entry; built-ins first, then custom. */
export function pickMeasurementTypes<T extends TypeRow>(
  types: T[],
  entries: { typeId: string }[],
  ownerId: string,
): T[] {
  const used = new Set(entries.map((e) => e.typeId));
  return types
    .filter((x) => x.ownerId === ownerId && x.deletedAt === null && !x.archived && used.has(x.id))
    .sort((a, b) => {
      const builtinA = a.key !== null ? 0 : 1;
      const builtinB = b.key !== null ? 0 : 1;
      return builtinA - builtinB || a.sortOrder - b.sortOrder;
    });
}

/** One type's values in [from, to], oldest first. */
/** Each live entry with the time of its live session; entries without one are dropped. */
export function entriesWithTime(
  entries: { sessionId: string; typeId: string; valueCm: number; deletedAt: number | null }[],
  sessions: { id: string; measuredAt: number; deletedAt: number | null }[],
): { typeId: string; measuredAt: number; valueCm: number }[] {
  const at = new Map(sessions.filter((x) => x.deletedAt === null).map((x) => [x.id, x.measuredAt]));
  const out: { typeId: string; measuredAt: number; valueCm: number }[] = [];
  for (const e of entries) {
    const measuredAt = at.get(e.sessionId);
    if (e.deletedAt === null && measuredAt !== undefined)
      out.push({ typeId: e.typeId, measuredAt, valueCm: e.valueCm });
  }
  return out;
}

export function buildMeasurementSeries(
  entries: { typeId: string; measuredAt: number; valueCm: number }[],
  typeId: string,
  from: number | null,
  to: number,
): Point[] {
  return entries
    .filter(
      (e) => e.typeId === typeId && (from === null || e.measuredAt >= from) && e.measuredAt <= to,
    )
    .sort((a, b) => a.measuredAt - b.measuredAt)
    .map((e) => ({ t: e.measuredAt, v: e.valueCm }));
}

/**
 * Several types' values in [from, to] as flat chart rows, oldest first: `{ t, [typeId]: cm | null }`,
 * one row per distinct time, `null` for a type with no entry at that time.
 */
export function buildMeasurementRows(
  entries: { typeId: string; measuredAt: number; valueCm: number }[],
  typeIds: string[],
  from: number | null,
  to: number,
): Record<string, number | null>[] {
  const wanted = new Set(typeIds);
  const byTime = new Map<number, Record<string, number | null>>();
  for (const e of entries) {
    if (!wanted.has(e.typeId) || (from !== null && e.measuredAt < from) || e.measuredAt > to)
      continue;
    let row = byTime.get(e.measuredAt);
    if (!row) {
      row = { t: e.measuredAt, ...Object.fromEntries(typeIds.map((id) => [id, null])) };
      byTime.set(e.measuredAt, row);
    }
    row[e.typeId] = e.valueCm;
  }
  return [...byTime.values()].sort((a, b) => (a.t as number) - (b.t as number));
}

type MedRow = {
  id: string;
  ownerId: string;
  active: boolean;
  deletedAt: number | null;
  startedOn: string;
};

/** The medication whose dose to draw: latest shot among live active ones, else the first by start date. */
export function chooseMedication<M extends MedRow>(
  meds: M[],
  shots: { medicationId: string; takenAt: number }[],
  ownerId: string,
): M | null {
  const live = meds
    .filter((m) => m.ownerId === ownerId && m.deletedAt === null && m.active)
    .sort((a, b) => a.startedOn.localeCompare(b.startedOn) || a.id.localeCompare(b.id));
  const latest = new Map<string, number>();
  for (const s of shots) {
    latest.set(s.medicationId, Math.max(latest.get(s.medicationId) ?? -Infinity, s.takenAt));
  }
  let best: M | null = null;
  let bestAt = -Infinity;
  for (const m of live) {
    const at = latest.get(m.id);
    if (at !== undefined && at > bestAt) {
      best = m;
      bestAt = at;
    }
  }
  return best ?? live[0] ?? null;
}

export type WeekRow = { t: number; severity: number; dose: number | null };

function weekStartOf(at: number): Date {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
}

/**
 * Contiguous weekly rows from the first week with a side effect (or the range start) to the week of `to`:
 * the worst severity that week (0 when none) and the dose in effect at the end of the week.
 * Empty when no side effect falls inside the range.
 */
export function sideEffectDoseRows(
  checkins: { id: string; at: number }[],
  effects: { checkinId: string; severity: number }[],
  changes: { id: string; doseMg: number; effectiveFrom: number }[],
  from: number | null,
  to: number,
): WeekRow[] {
  const atOf = new Map(checkins.map((c) => [c.id, c.at]));
  const items = effects.flatMap((e) => {
    const at = atOf.get(e.checkinId);
    if (at === undefined || (from !== null && at < from) || at > to) return [];
    return [{ at, severity: e.severity as 1 | 2 | 3 }];
  });
  if (items.length === 0) return [];
  const byWeek = new Map(sideEffectsByWeek(items).map((w) => [w.weekStart, w.maxSeverity]));
  const first = weekStartOf(from ?? Math.min(...items.map((i) => i.at)));
  const last = weekStartOf(to).getTime();
  const rows: WeekRow[] = [];
  for (
    let d = first;
    d.getTime() <= last;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)
  ) {
    const weekEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7).getTime() - 1;
    const end = Math.min(weekEnd, to);
    rows.push({
      t: d.getTime(),
      severity: byWeek.get(d.getTime()) ?? 0,
      dose: doseSteps(changes, end, end)[0]?.v ?? null,
    });
  }
  return rows;
}

/** People other than me who share weight, and who to preselect: the viewed person if among them, else the first. */
export function comparisonPartner(
  visibility: VisibilityEntry[],
  meId: string,
  viewingId: string,
): { candidates: VisibilityEntry[]; selected: string | null } {
  const candidates = visibility.filter(
    (v) => v.ownerId !== meId && v.categories.includes('weight'),
  );
  const selected =
    candidates.find((c) => c.ownerId === viewingId)?.ownerId ?? candidates[0]?.ownerId ?? null;
  return { candidates, selected };
}

export type ComparisonPerson = { startDate: string | null; weights: Point[] };

function startOfDate(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * Both people's change since a common start T (the later start date, not before the range start).
 * Baseline = last weight at or before T, else the first weight after it. Values are the loss (kg or %).
 */
export function buildComparison(
  me: ComparisonPerson,
  other: ComparisonPerson,
  from: number | null,
  now: number,
  mode: 'kg' | 'pct',
): { startT: number; me: Point[]; other: Point[] } | null {
  if (me.weights.length === 0 || other.weights.length === 0) return null;
  const sortedOf = (p: ComparisonPerson) => [...p.weights].sort((a, b) => a.t - b.t);
  const starts = [me, other].map((p) =>
    p.startDate ? startOfDate(p.startDate) : Math.min(...p.weights.map((w) => w.t)),
  );
  const startT = Math.max(...starts, from ?? -Infinity);
  const series = (p: ComparisonPerson): Point[] => {
    const sorted = sortedOf(p);
    const base =
      [...sorted].reverse().find((w) => w.t <= startT) ?? sorted.find((w) => w.t > startT);
    if (!base) return [];
    const pts = sorted.filter((w) => w.t >= startT && w.t <= now);
    if (pts.length === 0) return [];
    const rel = relativeSeries(pts, base.v, mode);
    return rel[0] && rel[0].t === startT ? rel : [{ t: startT, v: 0 }, ...rel];
  };
  const meSeries = series(me);
  const otherSeries = series(other);
  if (meSeries.length === 0 || otherSeries.length === 0) return null;
  return { startT, me: meSeries, other: otherSeries };
}

/** Neutral BMI reference lines drawn on the BMI chart. */
export const BMI_REFERENCE_LINES = [18.5, 25, 30] as const;

/** BMI = kg / m². Null when the height is not a positive finite number. */
export function bmiOf(kg: number, heightCm: number): number | null {
  if (!Number.isFinite(heightCm) || heightCm <= 0) return null;
  const m = heightCm / 100;
  return kg / (m * m);
}

/** Each weight as a BMI point, input order kept; empty for an invalid height. */
export function bmiPoints(weights: Point[], heightCm: number): Point[] {
  const out: Point[] = [];
  for (const w of weights) {
    const v = bmiOf(w.v, heightCm);
    if (v === null) return [];
    out.push({ t: w.t, v });
  }
  return out;
}

/** BMI of the newest weight with t <= now, or null. */
export function latestBmi(weights: Point[], heightCm: number, now: number): number | null {
  let newest: Point | null = null;
  for (const w of weights) if (w.t <= now && (newest === null || w.t > newest.t)) newest = w;
  return newest === null ? null : bmiOf(newest.v, heightCm);
}

const LABEL_OFFSET = 3;
const LABEL_GAP = 4;

/**
 * Where to draw the dose labels of a chart's dose lines (`x` of each line, sorted, and its label's
 * width): just right of the line, or left of it when it would run past `right`, on the first row
 * where it clears the labels already there. Close dose changes (a long range) so stack instead of
 * overlapping.
 */
export function placeDoseLabels(
  labels: { x: number; width: number }[],
  right: number,
): { x: number; row: number }[] {
  const rowEnds: number[] = [];
  return labels.map(({ x: line, width }) => {
    const x =
      line + LABEL_OFFSET + width > right ? line - LABEL_OFFSET - width : line + LABEL_OFFSET;
    let row = rowEnds.findIndex((end) => x >= end + LABEL_GAP);
    if (row === -1) row = rowEnds.length;
    rowEnds[row] = x + width;
    return { x, row };
  });
}
