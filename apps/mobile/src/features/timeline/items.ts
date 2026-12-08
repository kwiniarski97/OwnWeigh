import type { EntityName, PhotoPose } from '@ow/shared';
import type { FileState } from '../../db/schema';

export type TimelineItem = {
  key: string;
  kind: 'weight' | 'measurement' | 'shot' | 'checkin' | 'dose_change' | 'photo';
  at: number;
  ownerId: string;
  entity: EntityName;
  id: string;
  summary: Record<string, unknown>;
};

export type PhotoSummary = {
  id: string;
  ownerId: string;
  pose: PhotoPose | null;
  width: number;
  height: number;
  fileState?: FileState;
};

type Row = { id: string; ownerId: string; deletedAt: number | null };

export type ItemRows = {
  weights: (Row & { measuredAt: number; weightKg: number; note: string | null })[];
  sessions: (Row & { measuredAt: number })[];
  photos: (Row & {
    takenAt: number;
    pose: string | null;
    sessionId: string | null;
    width: number;
    height: number;
    fileState?: FileState;
  })[];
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
  /** Optional: only the timeline lists check-in side effects. */
  sideEffects?: (Row & { checkinId: string; tag: string; customName: string | null })[];
};

export type SideEffectSummary = { tag: string; customName: string | null };

const POSE_ORDER = ['front', 'side', 'back'];

function toPose(pose: string | null): PhotoPose | null {
  return pose !== null && POSE_ORDER.includes(pose) ? (pose as PhotoPose) : null;
}

function byPose(a: PhotoSummary, b: PhotoSummary): number {
  const ra = a.pose === null ? POSE_ORDER.length : POSE_ORDER.indexOf(a.pose);
  const rb = b.pose === null ? POSE_ORDER.length : POSE_ORDER.indexOf(b.pose);
  return ra - rb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Maps rows to feed items, oldest first. Deleted rows are skipped. A measurement item is one session at the
 * session's time, holding its live entries; a session without live entries, or an entry whose session is not
 * here and live, gives nothing. A session's photos (same owner) ride on its item; photos without a standalone
 * place (no session, or a session that gives no item) are grouped by owner and takenAt into photo items.
 */
export function buildItems(rows: ItemRows): TimelineItem[] {
  const items: TimelineItem[] = [];
  // Change against the previous (older) live weigh-in of the same owner, rounded as shown (0.1 kg).
  const lastWeight = new Map<string, number>();
  const liveWeights = rows.weights
    .filter((w) => w.deletedAt === null)
    .sort((a, b) => a.measuredAt - b.measuredAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const w of liveWeights) {
    const before = lastWeight.get(w.ownerId);
    lastWeight.set(w.ownerId, w.weightKg);
    const raw = before === undefined ? null : Math.round((w.weightKg - before) * 10) / 10;
    items.push({
      key: `weight:${w.id}`,
      kind: 'weight',
      at: w.measuredAt,
      ownerId: w.ownerId,
      entity: 'weight_entries',
      id: w.id,
      summary: { weightKg: w.weightKg, deltaKg: raw === null ? null : raw + 0, note: w.note },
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
        summary: { values: [value], photos: [] as PhotoSummary[] },
      });
  }
  const standalone = new Map<string, TimelineItem>();
  for (const p of rows.photos) {
    if (p.deletedAt !== null) continue;
    const summary: PhotoSummary = {
      id: p.id,
      ownerId: p.ownerId,
      pose: toPose(p.pose),
      width: p.width,
      height: p.height,
      fileState: p.fileState,
    };
    const card = p.sessionId === null ? undefined : groups.get(p.sessionId);
    if (card && card.ownerId === p.ownerId) {
      (card.summary.photos as PhotoSummary[]).push(summary);
      continue;
    }
    // A photo that is attached somewhere stays out of my editable standalone group.
    const fallback = p.sessionId !== null;
    const key = `photo:${p.ownerId}:${p.takenAt}${fallback ? ':fallback' : ''}`;
    const existing = standalone.get(key);
    if (existing) (existing.summary.photos as PhotoSummary[]).push(summary);
    else
      standalone.set(key, {
        key,
        kind: 'photo',
        at: p.takenAt,
        ownerId: p.ownerId,
        entity: 'photos',
        id: p.id,
        summary: { photos: [summary], fallback },
      });
  }
  for (const g of [...groups.values(), ...standalone.values()]) {
    const list = g.summary.photos as PhotoSummary[];
    list.sort(byPose);
    // The item's id is its first photo, so it is stable whatever order the rows came in.
    if (g.kind === 'photo') g.id = list[0].id;
  }
  items.push(...groups.values(), ...standalone.values());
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
  const effectsByCheckin = new Map<string, SideEffectSummary[]>();
  for (const e of rows.sideEffects ?? []) {
    if (e.deletedAt !== null) continue;
    const key = `${e.ownerId}:${e.checkinId}`;
    const list = effectsByCheckin.get(key) ?? [];
    list.push({ tag: e.tag, customName: e.customName });
    effectsByCheckin.set(key, list);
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
      summary: {
        mood: c.mood,
        note: c.note,
        sideEffects: effectsByCheckin.get(`${c.ownerId}:${c.id}`) ?? [],
      },
    });
  }
  // The dose before each change, for the same owner and medication.
  const lastDose = new Map<string, number>();
  const liveChanges = rows.doseChanges
    .filter((d) => d.deletedAt === null)
    .sort((a, b) => a.effectiveFrom - b.effectiveFrom || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const d of liveChanges) {
    const medKey = `${d.ownerId}:${d.medicationId}`;
    const previousDoseMg = lastDose.get(medKey) ?? null;
    lastDose.set(medKey, d.doseMg);
    items.push({
      key: `dose_change:${d.id}`,
      kind: 'dose_change',
      at: d.effectiveFrom,
      ownerId: d.ownerId,
      entity: 'dose_changes',
      id: d.id,
      summary: { medicationId: d.medicationId, doseMg: d.doseMg, previousDoseMg },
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
