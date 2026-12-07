import { currentDose, nextSite, shotStatus, SITES } from '@wr/shared';
import type { Schedule, ShotStatus, Site } from '@wr/shared';
import type { TimelineItem } from '../timeline/items';

export type TodayShot = {
  medicationId: string;
  name: string;
  status: Exclude<ShotStatus, { state: 'none' }>;
  /** Null when the medication has no dose history and no shot yet. */
  doseMg: number | null;
  site: Site;
  /** Id of the medication's latest live shot, null when none. */
  lastShotId: string | null;
};

export type TodayModel = {
  weight: {
    currentKg: number;
    lostKg: number;
    progress0to1: number;
    startKg: number;
    goalKg: number;
  } | null;
  shot: TodayShot | null;
  latest: TimelineItem[];
};

type ShotRow = {
  id?: string;
  takenAt: number;
  site: string;
  doseMg?: number;
  deletedAt: number | null;
};

export type TodayInput = {
  profile: { startWeightKg: number; goalWeightKg: number } | null;
  latestWeight: { weightKg: number; measuredAt: number } | null;
  medications: {
    id: string;
    name: string;
    schedule: Schedule;
    active: boolean;
    startedOn: string;
  }[];
  shotsByMed: Record<string, ShotRow[]>;
  doseChanges: {
    id: string;
    medicationId: string;
    doseMg: number;
    effectiveFrom: number;
    deletedAt: number | null;
  }[];
  entries: TimelineItem[];
  now: Date;
};

const round = (n: number, digits: number) => {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
};

export const TODAY_LATEST_COUNT = 5;

export function buildTodayModel(input: TodayInput): TodayModel {
  const { profile, latestWeight, now } = input;

  let weight: TodayModel['weight'] = null;
  if (profile && latestWeight) {
    const { startWeightKg: start, goalWeightKg: goal } = profile;
    const current = latestWeight.weightKg;
    const progress =
      start > goal ? Math.min(Math.max((start - current) / (start - goal), 0), 1) : 0;
    weight = {
      currentKg: current,
      lostKg: round(start - current, 2),
      progress0to1: round(progress, 4),
      startKg: start,
      goalKg: goal,
    };
  }

  let shot: TodayShot | null = null;
  let shotSlot = Infinity;
  for (const med of input.medications) {
    const shots = (input.shotsByMed[med.id] ?? []).filter((s) => s.deletedAt === null);
    const status = shotStatus(med, shots, now);
    if (status.state === 'none') continue;
    const slot = status.slot.getTime();
    if (slot >= shotSlot) continue;
    shotSlot = slot;
    const last = shots.reduce<ShotRow | null>(
      (a, s) => (!a || s.takenAt > a.takenAt ? s : a),
      null,
    );
    const lastSite =
      last && (SITES as readonly string[]).includes(last.site) ? (last.site as Site) : null;
    shot = {
      medicationId: med.id,
      name: med.name,
      status,
      doseMg:
        currentDose(
          input.doseChanges.filter((c) => c.medicationId === med.id),
          now.getTime(),
        ) ??
        last?.doseMg ??
        null,
      site: nextSite(lastSite),
      lastShotId: last?.id ?? null,
    };
  }

  const latest = [...input.entries].sort((a, b) => b.at - a.at).slice(0, TODAY_LATEST_COUNT);
  return { weight, shot, latest };
}

/** Badge number: whole days from 24 h out, otherwise hours rounded up (at least 1). */
export function shotCountdown(slot: Date, now: Date): { unit: 'days' | 'hours'; count: number } {
  const hours = (slot.getTime() - now.getTime()) / 3600_000;
  if (hours >= 24) return { unit: 'days', count: Math.floor(hours / 24) };
  return { unit: 'hours', count: Math.max(1, Math.ceil(hours)) };
}
