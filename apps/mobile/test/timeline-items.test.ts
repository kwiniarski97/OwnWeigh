import { describe, expect, it } from 'vitest';
import { buildItems, buildTimeline, type ItemRows } from '../src/features/timeline/items';

process.env.TZ = 'Europe/Warsaw';

const o = 'owner';
const row = { ownerId: o, deletedAt: null as number | null };
const empty: ItemRows = {
  weights: [],
  sessions: [],
  photos: [],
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
      photos: [],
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

describe('buildItems summaries', () => {
  it('weight carries the rounded change against the previous live weigh-in', () => {
    const items = buildItems({
      ...empty,
      weights: [
        { ...row, id: 'w3', measuredAt: 30, weightKg: 81.8, note: null },
        { ...row, id: 'w1', measuredAt: 10, weightKg: 82.4, note: null },
        { ...row, id: 'w2', measuredAt: 20, weightKg: 99, note: null, deletedAt: 1 },
        { ...row, id: 'x1', ownerId: 'other', measuredAt: 15, weightKg: 70, note: null },
      ],
    });
    const delta = (id: string) => items.find((i) => i.id === id)!.summary.deltaKg;
    expect(delta('w1')).toBeNull();
    expect(delta('w3')).toBe(-0.6);
    expect(delta('x1')).toBeNull();
  });

  it('dose change carries the previous dose of the same medication', () => {
    const items = buildItems({
      ...empty,
      doseChanges: [
        { ...row, id: 'd2', medicationId: 'a', doseMg: 0.5, effectiveFrom: 20 },
        { ...row, id: 'd1', medicationId: 'a', doseMg: 0.25, effectiveFrom: 10 },
        { ...row, id: 'e1', medicationId: 'b', doseMg: 2, effectiveFrom: 15 },
        { ...row, id: 'd0', medicationId: 'a', doseMg: 9, effectiveFrom: 5, deletedAt: 1 },
      ],
    });
    const prev = (id: string) => items.find((i) => i.id === id)!.summary.previousDoseMg;
    expect(prev('d1')).toBeNull();
    expect(prev('d2')).toBe(0.25);
    expect(prev('e1')).toBeNull();
  });

  it('check-in lists its live side effects only', () => {
    const items = buildItems({
      ...empty,
      checkins: [{ ...row, id: 'c1', at: 10, mood: 3, note: null }],
      sideEffects: [
        { ...row, id: 'e1', checkinId: 'c1', tag: 'nausea', customName: null },
        { ...row, id: 'e2', checkinId: 'c1', tag: 'custom', customName: 'Swędzenie' },
        { ...row, id: 'e3', checkinId: 'c1', tag: 'fatigue', customName: null, deletedAt: 1 },
        { ...row, id: 'e4', checkinId: 'c2', tag: 'headache', customName: null },
      ],
    });
    expect(items[0].summary.sideEffects).toEqual([
      { tag: 'nausea', customName: null },
      { tag: 'custom', customName: 'Swędzenie' },
    ]);
  });
});

const local = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min).getTime();
const ALL = new Set(['weight', 'measurement', 'shot', 'checkin', 'dose_change', 'photo'] as const);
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

describe('photos in the timeline', () => {
  const photo = (
    id: string,
    takenAt: number,
    extra: Partial<{
      ownerId: string;
      pose: 'front' | 'side' | 'back' | null;
      sessionId: string | null;
      deletedAt: number | null;
      fileState: 'pending' | 'synced' | 'remote';
    }> = {},
  ) => ({ ...row, id, takenAt, pose: null, sessionId: null, width: 30, height: 40, ...extra });
  const session = (id: string, measuredAt: number) => ({ ...row, id, measuredAt });
  const entry = (id: string, sessionId: string) => ({
    ...row,
    id,
    sessionId,
    typeId: 't1',
    valueCm: 80,
  });

  it('standalone photos with same owner and takenAt form one item', () => {
    const items = buildItems({
      ...empty,
      photos: [
        photo('p1', 100),
        photo('p2', 100, { pose: 'side' }),
        photo('p3', 200),
        photo('p4', 100, { ownerId: 'someone' }),
      ],
    });
    expect(items.map((i) => [i.key, i.id])).toEqual([
      ['photo:owner:100', 'p2'],
      ['photo:someone:100', 'p4'],
      ['photo:owner:200', 'p3'],
    ]);
    expect(items[0]).toMatchObject({ kind: 'photo', entity: 'photos', at: 100 });
    expect((items[0].summary.photos as { id: string }[]).map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('attached photos appear in their session card, sorted by pose', () => {
    const items = buildItems({
      ...empty,
      sessions: [session('s1', 50)],
      measurements: [entry('m1', 's1')],
      photos: [
        photo('pz', 900, { sessionId: 's1' }),
        photo('pb', 900, { sessionId: 's1', pose: 'back' }),
        photo('pa', 900, { sessionId: 's1', pose: 'front' }),
        photo('pc', 900, { sessionId: 's1', pose: 'side' }),
        photo('pd', 900, { sessionId: 's1' }),
      ],
    });
    expect(items).toHaveLength(1);
    expect((items[0].summary.photos as { id: string }[]).map((p) => p.id)).toEqual([
      'pa',
      'pc',
      'pb',
      'pd',
      'pz',
    ]);
  });

  it('photo whose session is not visible falls back to a standalone item at takenAt', () => {
    const items = buildItems({
      ...empty,
      sessions: [session('gone', 50)],
      measurements: [],
      photos: [photo('p1', 700, { sessionId: 'gone' }), photo('p2', 800, { sessionId: 'unknown' })],
    });
    expect(items.map((i) => [i.kind, i.at, i.id])).toEqual([
      ['photo', 700, 'p1'],
      ['photo', 800, 'p2'],
    ]);
  });

  it('a fallback photo never becomes the id of my standalone group; poses sort; fileState rides along', () => {
    const items = buildItems({
      ...empty,
      photos: [
        photo('pz', 100, { sessionId: 'unknown' }),
        photo('pb', 100, { pose: 'back' }),
        photo('pa', 100, { pose: 'front', fileState: 'remote' }),
      ],
    });
    const standalone = items.find((i) => i.id === 'pa' || i.id === 'pb');
    expect(items).toHaveLength(2);
    expect(standalone?.id).toBe('pa');
    expect(
      (standalone!.summary.photos as { id: string; fileState?: string }[]).map((p) => p.id),
    ).toEqual(['pa', 'pb']);
    expect((standalone!.summary.photos as { fileState?: string }[])[0].fileState).toBe('remote');
    expect(items.find((i) => i.id === 'pz')?.key).toBe('photo:owner:100:fallback');
  });

  it('deleted photos are skipped', () => {
    const items = buildItems({
      ...empty,
      sessions: [session('s1', 50)],
      measurements: [entry('m1', 's1')],
      photos: [
        photo('p1', 100, { deletedAt: 3 }),
        photo('p2', 60, { sessionId: 's1', deletedAt: 3 }),
      ],
    });
    expect(items.map((i) => i.kind)).toEqual(['measurement']);
    expect(items[0].summary.photos).toEqual([]);
  });

  it('filter: photo off hides standalone photo items but keeps photos in measurement cards', () => {
    const rows: ItemRows = {
      ...empty,
      sessions: [session('s1', 50)],
      measurements: [entry('m1', 's1')],
      photos: [photo('p1', 100), photo('p2', 60, { sessionId: 's1' })],
    };
    const days = buildTimeline(rows, new Set(['measurement'] as const));
    const items = days.flatMap((d) => d.items);
    expect(items.map((i) => i.kind)).toEqual(['measurement']);
    expect(items[0].summary.photos).toHaveLength(1);
  });

  it('filter: only photo on hides measurement cards', () => {
    const rows: ItemRows = {
      ...empty,
      sessions: [session('s1', 50)],
      measurements: [entry('m1', 's1')],
      photos: [photo('p1', 100), photo('p2', 60, { sessionId: 's1' })],
    };
    const items = buildTimeline(rows, new Set(['photo'] as const)).flatMap((d) => d.items);
    expect(items.map((i) => i.kind)).toEqual(['photo']);
  });
});
