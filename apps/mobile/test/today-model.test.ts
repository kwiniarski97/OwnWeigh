import { describe, expect, it } from 'vitest';
import type { Schedule } from '@ow/shared';
import { buildTodayModel } from '../src/features/today/today-model';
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
