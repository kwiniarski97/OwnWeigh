/**
 * Fixed, made-up data for the visual snapshots. Pure and deterministic: the same owner and `now`
 * always give the same records, ids included. Dates are relative to `now` (the pinned clock).
 * Nothing here is real health data.
 */
import { v7 } from 'uuid';
import { MEASUREMENT_KEYS, SITES, builtinMeasurementTypeId } from '@ow/shared';
import type { LiveRecord, LiveRecordOf, MeasurementKey } from '@ow/shared';

export type Fixture = { records: LiveRecord[]; photoIds: string[] };

const TZ = 'Europe/Warsaw';
const DAY = 86_400_000;

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Offset of Warsaw from UTC at `ms`, in minutes. */
function warsawOffsetMin(ms: number): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
    .formatToParts(ms)
    .find((p) => p.type === 'timeZoneName')!.value; // "GMT+02:00"
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** YYYY-MM-DD of `ms` in Warsaw. */
function warsawDate(ms: number): string {
  return new Date(ms + warsawOffsetMin(ms) * 60_000).toISOString().slice(0, 10);
}

/** Epoch ms of the Warsaw wall-clock time `hh:mm` on the local day `date`. */
function warsawAt(date: string, hh: number, mm: number): number {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const naive = Date.UTC(y, mo - 1, d, hh, mm);
  const guess = naive - warsawOffsetMin(naive) * 60_000;
  return naive - warsawOffsetMin(guess) * 60_000;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

const WEIGHT_NOTES: Record<number, string> = {
  4: 'Po weekendzie u rodziny.',
  26: 'Rano, po nieprzespanej nocy – możliwe zatrzymanie wody.',
  48:
    'Pierwszy pomiar po zmianie dawki. Przez dwa dni lekkie mdłości po obiedzie, apetyt wyraźnie ' +
    'mniejszy, więcej wody w ciągu dnia i krótki spacer po kolacji.',
};

const CHECKIN_NOTES: (string | null)[] = [
  'Dobry tydzień, dużo spacerów.',
  null,
  'Po zwiększeniu dawki trochę słabiej przez pierwsze dwa dni, potem bez zmian. Jem mniejsze ' +
    'porcje i częściej, wieczorem czasem zgaga.',
  null,
  'Bez uwag.',
  'Waga stoi od tygodnia, ale obwody spadają.',
  null,
  'Lepszy sen, mniej podjadania wieczorem. Na zakupach wybieram rzeczy z listy i nie kupuję ' +
    'słodyczy na zapas – to działa lepiej niż zakazy.',
  null,
  'Spokojny tydzień.',
];
const CHECKIN_MOODS = [4, 3, 2, 3, 4, 3, 4, 5, 4, 5];

const MEASUREMENTS: Record<MeasurementKey | 'calf', [number, number]> = {
  waist: [112, 99],
  hips: [118, 110],
  chest: [114, 106],
  neck: [42, 39],
  upper_arm: [36, 33],
  thigh: [64, 59],
  calf: [41, 39],
};

export function buildFixture(ownerId: string, now: number): Fixture {
  const rand = mulberry32(1);
  const randomBytes = () => Uint8Array.from({ length: 16 }, () => Math.floor(rand() * 256));
  const id = (msecs: number) => v7({ msecs, random: randomBytes() });
  const base = (at: number) => ({ ownerId, createdAt: at, updatedAt: at, deletedAt: null });

  const records: LiveRecord[] = [];
  const push = <E extends LiveRecord['entity']>(r: LiveRecordOf<E>) => records.push(r);

  const today = warsawDate(now);
  const startDate = addDays(today, -120);

  push<'profile'>({
    entity: 'profile',
    id: ownerId,
    ...base(warsawAt(startDate, 8, 0)),
    heightCm: 178,
    startWeightKg: 104,
    startDate,
    goalWeightKg: 85,
  });

  // Weights: every 2 days at 07:30, 104.0 → about 92.4 kg, faster at first, ±0.4 kg noise.
  const weighIns = 61;
  for (let i = 0; i < weighIns; i++) {
    const t = i / (weighIns - 1);
    const trend = 104 - 11.6 * (1 - (1 - t) ** 1.4);
    const noise = i === 0 || i === weighIns - 1 ? 0 : (rand() - 0.5) * 0.8;
    const at = warsawAt(addDays(startDate, i * 2), 7, 30);
    push<'weight_entries'>({
      entity: 'weight_entries',
      id: id(at),
      ...base(at),
      measuredAt: at,
      weightKg: round1(trend + noise),
      note: WEIGHT_NOTES[i] ?? null,
    });
  }

  // Medication: weekly on Tuesday 09:00, 16 shots, the last on 2026-06-09; the dose rises every 4 weeks.
  const lastShotDate = addDays(today, -6); // Monday → the Tuesday before
  const firstShotDate = addDays(lastShotDate, -15 * 7);
  const medStart = warsawAt(firstShotDate, 8, 0);
  const medicationId = id(medStart);
  push<'medications'>({
    entity: 'medications',
    id: medicationId,
    ...base(medStart),
    name: 'Semaglutyd – wstrzykiwacz raz w tygodniu',
    schedule: { type: 'weekly', weekday: 2, time: '09:00' },
    active: true,
    startedOn: firstShotDate,
  });
  const doses = [0.25, 0.5, 1.0, 1.7];
  for (let week = 0; week < 16; week++) {
    const at = warsawAt(addDays(firstShotDate, week * 7), 9, 0);
    const doseMg = doses[Math.floor(week / 4)];
    if (week % 4 === 0) {
      push<'dose_changes'>({
        entity: 'dose_changes',
        id: id(at - 60_000),
        ...base(at - 60_000),
        medicationId,
        doseMg,
        effectiveFrom: at - 60_000,
      });
    }
    push<'shots'>({
      entity: 'shots',
      id: id(at),
      ...base(at),
      medicationId,
      takenAt: at,
      doseMg,
      site: SITES[week % SITES.length],
      note: week === 8 ? 'Nowy wstrzykiwacz.' : null,
    });
  }

  // Measurement types: the six built-ins and one custom type with a long name.
  const typesAt = warsawAt(startDate, 8, 5);
  const typeIds: Record<string, string> = {};
  MEASUREMENT_KEYS.forEach((key, i) => {
    typeIds[key] = builtinMeasurementTypeId(ownerId, key);
    push<'measurement_types'>({
      entity: 'measurement_types',
      id: typeIds[key],
      ...base(typesAt),
      key,
      customName: null,
      sortOrder: i,
      archived: false,
    });
  });
  typeIds.calf = id(typesAt);
  push<'measurement_types'>({
    entity: 'measurement_types',
    id: typeIds.calf,
    ...base(typesAt),
    key: null,
    customName: 'Obwód łydki prawej (stojąc)',
    sortOrder: MEASUREMENT_KEYS.length,
    archived: false,
  });

  // A measurement session every 14 days with all seven values, trending down.
  const sessions = 9;
  for (let s = 0; s < sessions; s++) {
    const at = warsawAt(addDays(startDate, s * 14), 8, 10);
    const sessionId = id(at);
    push<'measurement_sessions'>({
      entity: 'measurement_sessions',
      id: sessionId,
      ...base(at),
      measuredAt: at,
    });
    const t = s / (sessions - 1);
    for (const [key, [from, to]] of Object.entries(MEASUREMENTS)) {
      push<'measurement_entries'>({
        entity: 'measurement_entries',
        id: id(at),
        ...base(at),
        sessionId,
        typeId: typeIds[key],
        valueCm: round1(from + (to - from) * t + (rand() - 0.5) * 0.6),
      });
    }
  }

  // Ten check-ins, roughly every 11 days, the last one yesterday evening.
  for (let c = 0; c < 10; c++) {
    const at = warsawAt(addDays(today, -1 - (9 - c) * 11), 20, 30);
    const checkinId = id(at);
    push<'checkins'>({
      entity: 'checkins',
      id: checkinId,
      ...base(at),
      at,
      mood: CHECKIN_MOODS[c],
      note: CHECKIN_NOTES[c]!,
    });
    if (c === 2 || c === 8) {
      push<'side_effects'>({
        entity: 'side_effects',
        id: id(at),
        ...base(at),
        checkinId,
        tag: 'nausea',
        customName: null,
        severity: 2,
      });
    }
    if (c === 2) {
      push<'side_effects'>({
        entity: 'side_effects',
        id: id(at),
        ...base(at),
        checkinId,
        tag: 'custom',
        customName: 'Zgaga wieczorem po większym posiłku',
        severity: 1,
      });
    }
  }

  // Photos: a front/side/back session 30 days ago and one front photo 2 days ago.
  const photoIds: string[] = [];
  const sessionAt = warsawAt(addDays(today, -30), 8, 15);
  const photoSession = id(sessionAt);
  const photo = (at: number, pose: 'front' | 'side' | 'back', sessionId: string | null) => {
    const photoId = id(at);
    photoIds.push(photoId);
    push<'photos'>({
      entity: 'photos',
      id: photoId,
      ...base(at),
      takenAt: at,
      pose,
      sessionId,
      width: 600,
      height: 800,
    });
  };
  photo(sessionAt, 'front', photoSession);
  photo(sessionAt + 60_000, 'side', photoSession);
  photo(sessionAt + 120_000, 'back', photoSession);
  photo(warsawAt(addDays(today, -2), 7, 40), 'front', null);

  const ruleAt = warsawAt(startDate, 8, 20);
  push<'reminder_rules'>({
    entity: 'reminder_rules',
    id: id(ruleAt),
    ...base(ruleAt),
    kind: 'weigh_in',
    schedule: { type: 'weekly', weekday: 1, time: '07:30' },
    enabled: true,
  });

  return { records, photoIds };
}
