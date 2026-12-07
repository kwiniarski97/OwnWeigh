import type { EntityName } from '@ow/shared';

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
  sessions: (Row & { measuredAt: number })[];
  measurements: (Row & { sessionId: string; typeId: string; valueCm: number })[];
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

/**
 * Maps rows to feed items, oldest first. Deleted rows are skipped. A measurement item is one session at the
 * session's time, holding its live entries; a session without live entries, or an entry whose session is not
 * here and live, gives nothing.
 */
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
  const sessions = new Map(rows.sessions.filter((x) => x.deletedAt === null).map((x) => [x.id, x]));
  const groups = new Map<string, TimelineItem>();
  for (const m of rows.measurements) {
    if (m.deletedAt !== null) continue;
    const session = sessions.get(m.sessionId);
    // Only the session owner's entries: someone else's record could name this session id.
    if (!session || session.ownerId !== m.ownerId) continue;
    const value = { id: m.id, typeId: m.typeId, valueCm: m.valueCm };
    const existing = groups.get(session.id);
    if (existing) (existing.summary.values as unknown[]).push(value);
    else
      groups.set(session.id, {
        key: `measurement:${session.id}`,
        kind: 'measurement',
        at: session.measuredAt,
        ownerId: session.ownerId,
        entity: 'measurement_sessions',
        id: session.id,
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
