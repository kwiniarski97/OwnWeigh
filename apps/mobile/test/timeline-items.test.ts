import { describe, expect, it } from 'vitest';
import { buildItems, buildTimeline, type ItemRows } from '../src/features/timeline/items';

process.env.TZ = 'Europe/Warsaw';

const o = 'owner';
const row = { ownerId: o, deletedAt: null as number | null };
const empty: ItemRows = {
  weights: [],
  sessions: [],
  measurements: [],
  shots: [],
  checkins: [],
  doseChanges: [],
};

describe('buildItems', () => {
  it('merges measurements of one session and skips deleted rows', () => {
    const items = buildItems({
      weights: [
        { ...row, id: 'w1', measuredAt: 10, weightKg: 90, note: null },
        { ...row, id: 'w2', measuredAt: 11, weightKg: 91, note: null, deletedAt: 1 },
      ],
      sessions: [
        { ...row, id: 's20', measuredAt: 20 },
        { ...row, id: 's30', measuredAt: 30 },
      ],
      measurements: [
        { ...row, id: 'm1', sessionId: 's20', typeId: 't1', valueCm: 80 },
        { ...row, id: 'm2', sessionId: 's20', typeId: 't2', valueCm: 100 },
        { ...row, id: 'm3', sessionId: 's30', typeId: 't1', valueCm: 79 },
      ],
      shots: [
        {
          ...row,
          id: 's1',
          medicationId: 'a',
          takenAt: 40,
          doseMg: 0.5,
          site: 'arm_left',
          note: null,
        },
      ],
      checkins: [{ ...row, id: 'c1', at: 50, mood: 4, note: 'ok' }],
      doseChanges: [{ ...row, id: 'd1', medicationId: 'a', doseMg: 1, effectiveFrom: 60 }],
    });
    expect(items.map((i) => [i.kind, i.at])).toEqual([
      ['weight', 10],
      ['measurement', 20],
      ['measurement', 30],
      ['shot', 40],
      ['checkin', 50],
      ['dose_change', 60],
    ]);
    const merged = items.find((i) => i.at === 20)!;
    expect(merged).toMatchObject({
      key: 'measurement:s20',
      entity: 'measurement_sessions',
      id: 's20',
    });
    expect(merged.summary.values).toHaveLength(2);
  });

  it("entries group by sessionId at the session's time", () => {
    const items = buildItems({
      ...empty,
      sessions: [
        { ...row, id: 'a', measuredAt: 500 },
        { ...row, id: 'b', measuredAt: 500 },
      ],
      measurements: [
        { ...row, id: 'm1', sessionId: 'a', typeId: 't1', valueCm: 80 },
        { ...row, id: 'm2', sessionId: 'b', typeId: 't1', valueCm: 81 },
        { ...row, id: 'm3', sessionId: 'a', typeId: 't2', valueCm: 90 },
      ],
    });
    expect(items.map((i) => [i.id, i.at, (i.summary.values as unknown[]).length])).toEqual([
      ['a', 500, 2],
      ['b', 500, 1],
    ]);
  });

  it("another owner's entry that names a session is skipped", () => {
    const items = buildItems({
      ...empty,
      sessions: [{ ...row, id: 's', measuredAt: 10 }],
      measurements: [
        { ...row, id: 'm1', sessionId: 's', typeId: 't1', valueCm: 80 },
        { ...row, ownerId: 'intruder', id: 'm2', sessionId: 's', typeId: 't2', valueCm: 1 },
      ],
    });
    expect((items[0].summary.values as { id: string }[]).map((v) => v.id)).toEqual(['m1']);
  });

  it('entry without a visible session is skipped', () => {
    const items = buildItems({
      ...empty,
      sessions: [
        { ...row, id: 'gone', measuredAt: 10, deletedAt: 5 },
        { ...row, id: 'empty', measuredAt: 20 },
      ],
      measurements: [
        { ...row, id: 'm1', sessionId: 'gone', typeId: 't1', valueCm: 80 },
        { ...row, id: 'm2', sessionId: 'missing', typeId: 't1', valueCm: 80 },
        { ...row, id: 'm3', sessionId: 'empty', typeId: 't1', valueCm: 80, deletedAt: 5 },
      ],
    });
    expect(items).toEqual([]);
  });
});

const local = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min).getTime();
const ALL = new Set(['weight', 'measurement', 'shot', 'checkin', 'dose_change'] as const);
const shot = (id: string, takenAt: number) => ({
  ...row,
  id,
  medicationId: 'a',
  takenAt,
  doseMg: 0.5,
  site: 'arm_left',
  note: null,
});

describe('buildTimeline', () => {
  it('merges 3 measurements of one session into one item', () => {
    const days = buildTimeline(
      {
        ...empty,
        sessions: [{ ...row, id: 's', measuredAt: local(5, 8) }],
        measurements: [
          { ...row, id: 'm1', sessionId: 's', typeId: 't1', valueCm: 80 },
          { ...row, id: 'm2', sessionId: 's', typeId: 't2', valueCm: 100 },
          { ...row, id: 'm3', sessionId: 's', typeId: 't3', valueCm: 40 },
        ],
      },
      ALL,
    );
    expect(days).toHaveLength(1);
    expect(days[0].items).toHaveLength(1);
    expect(days[0].items[0].summary.values).toHaveLength(3);
  });

  it('puts 23:30 and 00:30 local into different days', () => {
    const days = buildTimeline(
      { ...empty, shots: [shot('a', local(5, 23, 30)), shot('b', local(6, 0, 30))] },
      ALL,
    );
    expect(days.map((d) => d.day)).toEqual(['2026-12-06', '2026-12-05']);
  });

  it('filters by kind', () => {
    const days = buildTimeline(
      {
        ...empty,
        shots: [shot('a', local(5, 9))],
        weights: [{ ...row, id: 'w', measuredAt: local(5, 8), weightKg: 90, note: null }],
        checkins: [{ ...row, id: 'c', at: local(5, 10), mood: 3, note: null }],
      },
      new Set(['shot']),
    );
    expect(days.flatMap((d) => d.items.map((i) => i.kind))).toEqual(['shot']);
  });

  it('sorts newest first within and across days', () => {
    const days = buildTimeline(
      {
        ...empty,
        shots: [shot('a', local(5, 9)), shot('b', local(6, 7)), shot('c', local(5, 20))],
      },
      ALL,
    );
    expect(days.map((d) => d.day)).toEqual(['2026-12-06', '2026-12-05']);
    expect(days[1].items.map((i) => i.id)).toEqual(['c', 'a']);
  });

  it('is empty when nothing matches', () => {
    expect(buildTimeline(empty, ALL)).toEqual([]);
  });
});
