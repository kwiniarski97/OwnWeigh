import { describe, expect, it } from 'vitest';
import type { Schedule } from '@ow/shared';
import {
  buildTodayModel,
  shotDueByToday,
  TREND_DAYS,
  weightTrend,
} from '../src/features/today/today-model';
import { buildItems, type TimelineItem } from '../src/features/timeline/items';

const weekly: Schedule = { type: 'weekly', weekday: 7, time: '18:00' };
const profile = { startWeightKg: 100, goalWeightKg: 80 };
// Wednesday 2026-12-02 12:00 local; the next Sunday slot is 2026-12-06 18:00.
const now = new Date(2026, 11, 2, 12, 0);
const base = {
  profile,
  latestWeight: { weightKg: 92.4, measuredAt: now.getTime() - 3600_000 },
  medications: [],
  shotsByMed: {},
  doseChanges: [],
  entries: [] as TimelineItem[],
  now,
};
const med = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Med ${id}`,
  schedule: weekly,
  active: true,
  startedOn: '2026-10-01',
  ...over,
});
const item = (n: number): TimelineItem => ({
  key: `weight:${n}`,
  kind: 'weight',
  at: n,
  ownerId: 'o',
  entity: 'weight_entries',
  id: String(n),
  summary: {},
});

describe('weight trend', () => {
  const DAY = 86_400_000;
  const latest = { weightKg: 92.4, measuredAt: now.getTime() };

  it('exposes the reading time', () => {
    expect(buildTodayModel(base).weight?.measuredAt).toBe(now.getTime() - 3600_000);
  });

  it('is the change since the earliest reading of the week, over whole days', () => {
    const t = weightTrend(latest, { weightKg: 93.2, measuredAt: now.getTime() - 5 * DAY });
    expect(t).toEqual({ deltaKg: -0.8, days: 5 });
    const m = buildTodayModel({
      ...base,
      weekStartWeight: { weightKg: 93.2, measuredAt: now.getTime() - 5 * DAY },
    });
    expect(m.weight?.trend).toEqual({ deltaKg: -0.8, days: 5 });
  });

  it('is null without an earlier reading or within the same day', () => {
    expect(weightTrend(latest, null)).toBeNull();
    expect(weightTrend(latest, undefined)).toBeNull();
    expect(weightTrend(latest, { weightKg: 93, measuredAt: now.getTime() - 3600_000 })).toBeNull();
    expect(buildTodayModel(base).weight?.trend).toBeNull();
  });

  it('counts calendar days, so two readings on one day have no trend', () => {
    const morning = new Date(2026, 11, 2, 7, 0).getTime();
    const evening = new Date(2026, 11, 2, 19, 30).getTime();
    expect(
      weightTrend({ weightKg: 92, measuredAt: evening }, { weightKg: 92.5, measuredAt: morning }),
    ).toBeNull();
  });

  it('never exceeds the trend window at its edge', () => {
    // Window start is local midnight TREND_DAYS back; latest is as late as 23:59 today.
    const edge = new Date(2026, 11, 2 - TREND_DAYS, 0, 0).getTime();
    const late = new Date(2026, 11, 2, 23, 59).getTime();
    expect(
      weightTrend({ weightKg: 92, measuredAt: late }, { weightKg: 93, measuredAt: edge })?.days,
    ).toBe(TREND_DAYS);
  });

  it('flags a single reading', () => {
    expect(buildTodayModel(base).weight?.onlyReading).toBe(true);
    expect(buildTodayModel({ ...base, weightCount: 3 }).weight?.onlyReading).toBe(false);
  });

  it('reports a gain as positive', () => {
    const t = weightTrend(latest, { weightKg: 92, measuredAt: now.getTime() - 2 * DAY });
    expect(t?.deltaKg).toBeCloseTo(0.4, 5);
  });
});

describe('buildTodayModel weight', () => {
  it('computes lost kg and progress', () => {
    const m = buildTodayModel(base);
    expect(m.weight?.currentKg).toBe(92.4);
    expect(m.weight?.lostKg).toBeCloseTo(7.6, 5);
    expect(m.weight?.progress0to1).toBeCloseTo(0.38, 5);
  });

  it('gain above start gives progress 0 and negative lostKg', () => {
    const m = buildTodayModel({ ...base, latestWeight: { weightKg: 103, measuredAt: 1 } });
    expect(m.weight?.progress0to1).toBe(0);
    expect(m.weight?.lostKg).toBeCloseTo(-3, 5);
  });

  it('progress is 0 when start <= goal', () => {
    const m = buildTodayModel({
      ...base,
      profile: { startWeightKg: 70, goalWeightKg: 80 },
      latestWeight: { weightKg: 75, measuredAt: 1 },
    });
    expect(m.weight?.progress0to1).toBe(0);
  });

  it('clamps progress at 1 past the goal', () => {
    const m = buildTodayModel({ ...base, latestWeight: { weightKg: 78, measuredAt: 1 } });
    expect(m.weight?.progress0to1).toBe(1);
  });

  it('is null without a profile or without a weight', () => {
    expect(buildTodayModel({ ...base, profile: null }).weight).toBeNull();
    expect(buildTodayModel({ ...base, latestWeight: null }).weight).toBeNull();
  });
});

describe('buildTodayModel shot', () => {
  it('is null without active medications', () => {
    expect(buildTodayModel(base).shot).toBeNull();
    expect(
      buildTodayModel({ ...base, medications: [med('a', { active: false })] }).shot,
    ).toBeNull();
  });

  it('uses current dose and the site after the latest shot', () => {
    const m = buildTodayModel({
      ...base,
      medications: [med('a')],
      shotsByMed: {
        a: [
          { takenAt: new Date(2026, 10, 29, 18).getTime(), site: 'abdomen_left', deletedAt: null },
          { takenAt: new Date(2026, 10, 22, 18).getTime(), site: 'thigh_left', deletedAt: null },
        ],
      },
      doseChanges: [
        { id: 'x1', medicationId: 'a', doseMg: 0.25, effectiveFrom: 1, deletedAt: null },
        { id: 'x2', medicationId: 'a', doseMg: 0.5, effectiveFrom: 2, deletedAt: null },
        { id: 'x3', medicationId: 'b', doseMg: 9, effectiveFrom: 3, deletedAt: null },
      ],
    });
    expect(m.shot).toMatchObject({
      medicationId: 'a',
      name: 'Med a',
      doseMg: 0.5,
      site: 'abdomen_right',
    });
    expect(m.shot?.status.state).toBe('upcoming');
  });

  it('ignores deleted shots when choosing the site', () => {
    const m = buildTodayModel({
      ...base,
      medications: [med('a')],
      shotsByMed: {
        a: [
          { takenAt: new Date(2026, 10, 29, 18).getTime(), site: 'arm_left', deletedAt: 5 },
          { takenAt: new Date(2026, 10, 22, 18).getTime(), site: 'thigh_left', deletedAt: null },
        ],
      },
    });
    expect(m.shot?.site).toBe('thigh_right');
  });

  it('passes overdue through', () => {
    const m = buildTodayModel({ ...base, medications: [med('a')], now: new Date(2026, 11, 7, 10) });
    expect(m.shot?.status.state).toBe('overdue');
  });

  it('picks the medication with the earliest slot', () => {
    const daily: Schedule = { type: 'weekly', weekday: 3, time: '18:00' }; // Wed 18:00 today
    const m = buildTodayModel({
      ...base,
      medications: [med('a'), med('b', { schedule: daily })],
      shotsByMed: {
        a: [{ takenAt: new Date(2026, 10, 29, 18).getTime(), site: 'arm_left', deletedAt: null }],
        b: [{ takenAt: new Date(2026, 10, 25, 18).getTime(), site: 'arm_left', deletedAt: null }],
      },
    });
    expect(m.shot?.medicationId).toBe('b');
  });
});

describe('buildTodayModel latest', () => {
  it('keeps the 5 newest items', () => {
    const m = buildTodayModel({ ...base, entries: [1, 9, 3, 7, 5, 8, 2].map(item) });
    expect(m.latest.map((i) => i.at)).toEqual([9, 8, 7, 5, 3]);
  });
});

describe('buildTodayModel latest measurement', () => {
  it('today reads the latest measurement time from its session', () => {
    const row = { ownerId: 'o', deletedAt: null };
    const entries = buildItems({
      weights: [{ ...row, id: 'w', measuredAt: 400, weightKg: 90, note: null }],
      photos: [],
      sessions: [{ ...row, id: 's', measuredAt: 500 }],
      measurements: [{ ...row, id: 'm', sessionId: 's', typeId: 't', valueCm: 80 }],
      shots: [],
      checkins: [],
      doseChanges: [],
    });
    const m = buildTodayModel({ ...base, entries });
    expect(m.latest[0]).toMatchObject({ kind: 'measurement', id: 's', at: 500 });
  });
});

describe('shotDueByToday', () => {
  const now = new Date(2026, 11, 8, 9, 0);
  it('is true for overdue shots', () => {
    expect(shotDueByToday({ state: 'overdue', slot: new Date(2026, 11, 5, 8, 0) }, now)).toBe(true);
  });
  it('is true for a later slot today', () => {
    expect(shotDueByToday({ state: 'upcoming', slot: new Date(2026, 11, 8, 20, 0) }, now)).toBe(
      true,
    );
  });
  it('is false for tomorrow', () => {
    expect(shotDueByToday({ state: 'upcoming', slot: new Date(2026, 11, 9, 0, 5) }, now)).toBe(
      false,
    );
  });
});
