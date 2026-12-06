import type { EntityName } from '@wr/shared';

export type TimelineItem = {
  key: string;
  kind: 'weight' | 'measurement' | 'shot' | 'checkin' | 'dose_change';
  at: number;
  ownerId: string;
  entity: EntityName;
  id: string;
  summary: Record<string, unknown>;
};

type Row = { id: string; ownerId: string; deletedAt: number | null };

export type ItemRows = {
  weights: (Row & { measuredAt: number; weightKg: number; note: string | null })[];
  measurements: (Row & { typeId: string; measuredAt: number; valueCm: number })[];
  shots: (Row & {
    medicationId: string;
    takenAt: number;
    doseMg: number;
    site: string;
    note: string | null;
  })[];
  checkins: (Row & { at: number; mood: number; note: string | null })[];
  doseChanges: (Row & { medicationId: string; doseMg: number; effectiveFrom: number })[];
};

/** Maps rows to feed items, oldest first. Deleted rows are skipped; measurements sharing measuredAt merge. */
export function buildItems(rows: ItemRows): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const w of rows.weights) {
    if (w.deletedAt !== null) continue;
    items.push({
      key: `weight:${w.id}`,
      kind: 'weight',
      at: w.measuredAt,
      ownerId: w.ownerId,
      entity: 'weight_entries',
      id: w.id,
      summary: { weightKg: w.weightKg, note: w.note },
    });
  }
  const groups = new Map<string, TimelineItem>();
  for (const m of rows.measurements) {
    if (m.deletedAt !== null) continue;
    const key = `measurement:${m.ownerId}:${m.measuredAt}`;
    const value = { id: m.id, typeId: m.typeId, valueCm: m.valueCm };
    const existing = groups.get(key);
    if (existing) (existing.summary.values as unknown[]).push(value);
    else
      groups.set(key, {
        key,
        kind: 'measurement',
        at: m.measuredAt,
        ownerId: m.ownerId,
        entity: 'measurement_entries',
        id: m.id,
        summary: { values: [value] },
      });
  }
  items.push(...groups.values());
  for (const s of rows.shots) {
    if (s.deletedAt !== null) continue;
    items.push({
      key: `shot:${s.id}`,
      kind: 'shot',
      at: s.takenAt,
      ownerId: s.ownerId,
      entity: 'shots',
      id: s.id,
      summary: { medicationId: s.medicationId, doseMg: s.doseMg, site: s.site, note: s.note },
    });
  }
  for (const c of rows.checkins) {
    if (c.deletedAt !== null) continue;
    items.push({
      key: `checkin:${c.id}`,
      kind: 'checkin',
      at: c.at,
      ownerId: c.ownerId,
      entity: 'checkins',
      id: c.id,
      summary: { mood: c.mood, note: c.note },
    });
  }
  for (const d of rows.doseChanges) {
    if (d.deletedAt !== null) continue;
    items.push({
      key: `dose_change:${d.id}`,
      kind: 'dose_change',
      at: d.effectiveFrom,
      ownerId: d.ownerId,
      entity: 'dose_changes',
      id: d.id,
      summary: { medicationId: d.medicationId, doseMg: d.doseMg },
    });
  }
  return items.sort((a, b) => a.at - b.at);
}

export type TimelineKind = TimelineItem['kind'];
export type TimelineDay = { day: string; items: TimelineItem[] };

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** 'YYYY-MM-DD' in the device time zone. */
export function localDay(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Items of the chosen kinds grouped by local day, newest first within and across days. */
export function buildTimeline(rows: ItemRows, filter: ReadonlySet<TimelineKind>): TimelineDay[] {
  const items = buildItems(rows)
    .filter((i) => filter.has(i.kind))
    .reverse();
  const days: TimelineDay[] = [];
  for (const item of items) {
    const day = localDay(item.at);
    const last = days[days.length - 1];
    if (last?.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}
