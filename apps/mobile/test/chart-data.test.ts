import { describe, expect, it } from 'vitest';
import {
  BMI_REFERENCE_LINES,
  bmiOf,
  bmiPoints,
  latestBmi,
  chooseMedication,
  comparisonPartner,
  buildComparison,
  buildMeasurementSeries,
  buildMeasurementRows,
  entriesWithTime,
  pickMeasurementTypes,
  placeDoseLabels,
  sideEffectDoseRows,
} from '../src/features/charts/chart-data';

const DAY = 86_400_000;
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

describe('pickMeasurementTypes', () => {
  const ty = (id: string, key: string | null, sortOrder: number, extra = {}) => ({
    id,
    ownerId: 'o',
    key,
    customName: key ? null : id,
    sortOrder,
    archived: false,
    deletedAt: null as number | null,
    ...extra,
  });
  it('keeps live, non-archived types with an entry, built-ins first', () => {
    const types = [
      ty('c1', null, 0),
      ty('waist', 'waist', 5),
      ty('hips', 'hips', 1),
      ty('arch', 'neck', 2, { archived: true }),
      ty('del', 'thigh', 3, { deletedAt: 9 }),
      ty('noentry', 'chest', 4),
      ty('other', 'chest', 4, { ownerId: 'x' }),
    ];
    const entries = ['c1', 'waist', 'hips', 'arch', 'del', 'other'].map((typeId) => ({ typeId }));
    expect(pickMeasurementTypes(types, entries, 'o').map((x) => x.id)).toEqual([
      'hips',
      'waist',
      'c1',
    ]);
  });
  it('is empty without entries', () => {
    expect(pickMeasurementTypes([ty('a', 'waist', 0)], [], 'o')).toEqual([]);
  });
});

describe('buildMeasurementSeries', () => {
  it('filters by type and range, sorted by time', () => {
    const es = [
      { typeId: 'a', measuredAt: 300, valueCm: 3 },
      { typeId: 'a', measuredAt: 100, valueCm: 1 },
      { typeId: 'b', measuredAt: 200, valueCm: 2 },
      { typeId: 'a', measuredAt: 50, valueCm: 0.5 },
    ];
    expect(buildMeasurementSeries(es, 'a', 100, 400)).toEqual([
      { t: 100, v: 1 },
      { t: 300, v: 3 },
    ]);
    expect(buildMeasurementSeries(es, 'a', null, 200)).toEqual([
      { t: 50, v: 0.5 },
      { t: 100, v: 1 },
    ]);
  });
});

describe('entriesWithTime', () => {
  it('takes each live entry time from its live session', () => {
    const sessions = [
      { id: 's1', measuredAt: 100, deletedAt: null },
      { id: 's2', measuredAt: 200, deletedAt: 9 },
    ];
    const entries = [
      { sessionId: 's1', typeId: 'a', valueCm: 1, deletedAt: null },
      { sessionId: 's1', typeId: 'b', valueCm: 2, deletedAt: 9 },
      { sessionId: 's2', typeId: 'a', valueCm: 3, deletedAt: null },
      { sessionId: 'nope', typeId: 'a', valueCm: 4, deletedAt: null },
    ];
    expect(entriesWithTime(entries, sessions)).toEqual([
      { typeId: 'a', measuredAt: 100, valueCm: 1 },
    ]);
  });
});

describe('chooseMedication', () => {
  const med = (id: string, extra = {}) => ({
    id,
    ownerId: 'o',
    active: true,
    deletedAt: null as number | null,
    startedOn: '2026-01-01',
    ...extra,
  });
  it('picks the one with the latest shot', () => {
    const meds = [med('a'), med('b')];
    const shots = [
      { medicationId: 'a', takenAt: 10 },
      { medicationId: 'b', takenAt: 20 },
    ];
    expect(chooseMedication(meds, shots, 'o')?.id).toBe('b');
  });
  it('ignores deleted, inactive and foreign medications', () => {
    const meds = [
      med('a', { deletedAt: 1 }),
      med('b', { active: false }),
      med('c', { ownerId: 'x' }),
      med('d'),
    ];
    const shots = ['a', 'b', 'c'].map((medicationId) => ({ medicationId, takenAt: 99 }));
    expect(chooseMedication(meds, shots, 'o')?.id).toBe('d');
  });
  it('falls back to the first by start date, null when none', () => {
    const meds = [med('b', { startedOn: '2026-03-01' }), med('a', { startedOn: '2026-02-01' })];
    expect(chooseMedication(meds, [], 'o')?.id).toBe('a');
    expect(chooseMedication([], [], 'o')).toBeNull();
  });
});

describe('sideEffectDoseRows', () => {
  // Mon 2026-03-02 is a Monday.
  const checkins = [
    { id: 'c1', at: at(2026, 3, 3) },
    { id: 'c2', at: at(2026, 3, 18) },
  ];
  const effects = [
    { checkinId: 'c1', severity: 1 },
    { checkinId: 'c1', severity: 3 },
    { checkinId: 'c2', severity: 2 },
    { checkinId: 'zz', severity: 3 },
  ];
  const changes = [
    { id: 'd2.5', doseMg: 2.5, effectiveFrom: at(2026, 2, 1) },
    { id: 'd5', doseMg: 5, effectiveFrom: at(2026, 3, 10) },
  ];
  it('gives contiguous weekly rows with max severity and dose in effect', () => {
    const rows = sideEffectDoseRows(checkins, effects, changes, null, at(2026, 3, 20));
    expect(rows.map((r) => [r.severity, r.dose])).toEqual([
      [3, 2.5],
      [0, 5],
      [2, 5],
    ]);
    expect(rows[1].t - rows[0].t).toBe(7 * DAY);
  });
  it('is empty when no side effects fall in range', () => {
    expect(
      sideEffectDoseRows(checkins, effects, changes, at(2026, 3, 19), at(2026, 3, 20)),
    ).toEqual([]);
    expect(sideEffectDoseRows(checkins, [], changes, null, at(2026, 3, 20))).toEqual([]);
  });
  it('does not show a future dose change in the current week', () => {
    // Now is Wed Mar 18; the change on Fri Mar 20 is still ahead.
    const future = [
      { id: 'd2.5', doseMg: 2.5, effectiveFrom: at(2026, 2, 1) },
      { id: 'd5', doseMg: 5, effectiveFrom: at(2026, 3, 20) },
    ];
    const rows = sideEffectDoseRows(checkins, effects, future, null, at(2026, 3, 18));
    expect(rows[rows.length - 1].dose).toBe(2.5);
  });
  it('dose is null before any change', () => {
    const rows = sideEffectDoseRows(checkins, effects, [], null, at(2026, 3, 20));
    expect(rows.every((r) => r.dose === null)).toBe(true);
  });
});

describe('comparisonPartner', () => {
  const vis = [
    { ownerId: 'a', displayName: 'A', categories: ['notes'] as const },
    { ownerId: 'b', displayName: 'B', categories: ['weight'] as const },
    { ownerId: 'c', displayName: 'C', categories: ['weight', 'notes'] as const },
  ].map((v) => ({ ...v, categories: [...v.categories] }));
  it('lists only weight sharers excluding me', () => {
    expect(comparisonPartner(vis, 'me', 'x').candidates.map((c) => c.ownerId)).toEqual(['b', 'c']);
    expect(
      comparisonPartner(
        [...vis, { ownerId: 'me', displayName: 'Me', categories: ['weight'] }],
        'me',
        'x',
      ).candidates,
    ).toHaveLength(2);
  });
  it('preselects the viewed person if a sharer, else the first', () => {
    expect(comparisonPartner(vis, 'me', 'c').selected).toBe('c');
    expect(comparisonPartner(vis, 'me', 'me').selected).toBe('b');
    expect(comparisonPartner(vis, 'me', 'a').selected).toBe('b');
  });
  it('has none without sharers', () => {
    expect(comparisonPartner([vis[0]], 'me', 'me')).toEqual({ candidates: [], selected: null });
  });
});

describe('buildComparison', () => {
  const w = (d: number, v: number) => ({ t: at(2026, 1, d), v });
  const now = at(2026, 2, 1);
  it('starts at the later start date and baselines at the last weight at or before it', () => {
    const me = { startDate: '2026-01-05', weights: [w(1, 100), w(4, 98), w(10, 95)] };
    const other = { startDate: '2026-01-08', weights: [w(6, 80), w(9, 78), w(15, 76)] };
    const r = buildComparison(me, other, null, now, 'kg')!;
    expect(r.startT).toBe(new Date(2026, 0, 8).getTime());
    // me baseline: last weight <= Jan 8 is Jan 4 (98); points from T: Jan 10 (95)
    expect(r.me).toEqual([
      { t: r.startT, v: 0 },
      { t: w(10, 0).t, v: 3 },
    ]);
    // other baseline: Jan 6 (80); points from T: Jan 9 -> 2, Jan 15 -> 4
    expect(r.other.map((p) => p.v)).toEqual([0, 2, 4]);
  });
  it('uses the first weight after T when none before', () => {
    const me = { startDate: '2026-01-01', weights: [w(3, 90), w(5, 88)] };
    const other = { startDate: '2026-01-01', weights: [w(2, 70)] };
    const r = buildComparison(me, other, null, now, 'kg')!;
    expect(r.me.map((p) => p.v)).toEqual([0, 0, 2]);
    expect(r.other.map((p) => p.v)).toEqual([0, 0]);
  });
  it('does not start before the range start and clips to now', () => {
    const from = at(2026, 1, 9);
    const me = { startDate: '2026-01-01', weights: [w(1, 100), w(10, 90), w(28, 85)] };
    const other = { startDate: '2026-01-01', weights: [w(1, 50), w(12, 45)] };
    const r = buildComparison(me, other, from, at(2026, 1, 20), 'pct')!;
    expect(r.startT).toBe(from);
    expect(r.me.map((p) => p.v)).toEqual([0, 10]);
    expect(r.other.map((p) => p.v)).toEqual([0, 10]);
  });
  it('returns null when one person has no weights', () => {
    expect(
      buildComparison(
        { startDate: null, weights: [] },
        { startDate: null, weights: [w(1, 1)] },
        null,
        now,
        'kg',
      ),
    ).toBeNull();
  });
  it('keeps a gain as a plain negative loss value', () => {
    const me = { startDate: '2026-01-01', weights: [w(1, 80), w(2, 81)] };
    const other = { startDate: '2026-01-01', weights: [w(1, 70)] };
    expect(buildComparison(me, other, null, now, 'kg')!.me.map((p) => p.v)).toEqual([0, 0, -1]);
  });
  it('starts both series at T, without duplicating a weigh-in exactly at T', () => {
    const t0 = new Date(2026, 0, 1).getTime();
    const me = { startDate: '2026-01-01', weights: [{ t: t0, v: 80 }, w(2, 79)] };
    const other = { startDate: '2026-01-01', weights: [w(3, 70)] };
    const r = buildComparison(me, other, null, now, 'kg')!;
    expect(r.me[0]).toEqual({ t: t0, v: 0 });
    expect(r.me).toHaveLength(2);
    expect(r.other[0]).toEqual({ t: t0, v: 0 });
  });
  it('is null when someone has no weigh-in from T on', () => {
    const me = { startDate: '2026-01-01', weights: [w(1, 80), w(2, 79)] };
    const other = { startDate: '2026-01-20', weights: [w(1, 70)] };
    expect(buildComparison(me, other, null, now, 'kg')).toBeNull();
    // 1M range with nothing after the range start
    expect(
      buildComparison(me, { ...other, startDate: '2026-01-01' }, at(2026, 1, 25), now, 'kg'),
    ).toBeNull();
    // start date in the future
    expect(buildComparison({ ...me, startDate: '2026-03-01' }, other, null, now, 'kg')).toBeNull();
  });
});

describe('bmiOf', () => {
  it('computes kg / m²', () => {
    expect(bmiOf(80, 180)).toBeCloseTo(24.69, 2);
    expect(bmiOf(70, 175)).toBeCloseTo(22.86, 2);
  });
  it('is null for an invalid height', () => {
    expect(bmiOf(80, 0)).toBeNull();
    expect(bmiOf(80, -1)).toBeNull();
    expect(bmiOf(80, NaN)).toBeNull();
  });
});

describe('bmiPoints', () => {
  it('maps every weight and keeps the input order', () => {
    const r = bmiPoints(
      [
        { t: 2, v: 90 },
        { t: 1, v: 81 },
      ],
      180,
    );
    expect(r.map((p) => p.t)).toEqual([2, 1]);
    expect(r[0].v).toBeCloseTo(27.78, 2);
    expect(r[1].v).toBeCloseTo(25, 2);
  });
  it('is empty for no weights or an invalid height', () => {
    expect(bmiPoints([], 180)).toEqual([]);
    expect(bmiPoints([{ t: 1, v: 80 }], 0)).toEqual([]);
  });
});

describe('latestBmi', () => {
  const w = [
    { t: 1, v: 90 },
    { t: 3, v: 81 },
    { t: 5, v: 70 },
  ];
  it('uses the newest weight not after now', () => {
    expect(latestBmi(w, 180, 4)).toBeCloseTo(25, 2);
  });
  it('is null when nothing qualifies', () => {
    expect(latestBmi(w, 180, 0)).toBeNull();
    expect(latestBmi([], 180, 4)).toBeNull();
    expect(latestBmi(w, 0, 4)).toBeNull();
  });
});

describe('BMI_REFERENCE_LINES', () => {
  it('are 18.5, 25 and 30', () => {
    expect([...BMI_REFERENCE_LINES]).toEqual([18.5, 25, 30]);
  });
});

describe('buildMeasurementRows', () => {
  const e = (typeId: string, measuredAt: number, valueCm: number) => ({
    typeId,
    measuredAt,
    valueCm,
  });
  const d1 = at(2026, 1, 1);
  const d2 = at(2026, 1, 2);
  const d3 = at(2026, 1, 3);

  it('merges two types measured at different times', () => {
    const rows = buildMeasurementRows(
      [e('waist', d1, 90), e('hip', d2, 100), e('waist', d3, 89)],
      ['waist', 'hip'],
      null,
      d3,
    );
    expect(rows).toEqual([
      { t: d1, waist: 90, hip: null },
      { t: d2, waist: null, hip: 100 },
      { t: d3, waist: 89, hip: null },
    ]);
  });

  it('shares a row when measured at the same time', () => {
    const rows = buildMeasurementRows(
      [e('waist', d1, 90), e('hip', d1, 100)],
      ['waist', 'hip'],
      null,
      d3,
    );
    expect(rows).toEqual([{ t: d1, waist: 90, hip: 100 }]);
  });

  it('respects range and requested types', () => {
    const rows = buildMeasurementRows(
      [e('waist', d1, 90), e('waist', d2, 91), e('waist', d3, 92), e('neck', d2, 40)],
      ['waist'],
      d2,
      d2,
    );
    expect(rows).toEqual([{ t: d2, waist: 91 }]);
  });

  it('returns [] when nothing matches', () => {
    expect(buildMeasurementRows([e('waist', d1, 90)], ['hip'], null, d3)).toEqual([]);
  });
});

describe('placeDoseLabels', () => {
  it('keeps labels that fit side by side on the first row, to the right of their line', () => {
    expect(placeDoseLabels([{ x: 10, width: 30 }, { x: 100, width: 30 }], 300)).toEqual([
      { x: 13, row: 0 },
      { x: 103, row: 0 },
    ]);
  });

  it('moves a label that would overlap the previous one to the next row', () => {
    expect(
      placeDoseLabels(
        [
          { x: 10, width: 50 },
          { x: 40, width: 40 },
          { x: 70, width: 30 },
        ],
        300,
      ),
    ).toEqual([
      { x: 13, row: 0 },
      { x: 43, row: 1 },
      { x: 73, row: 0 },
    ]);
  });

  it('puts a label that would run past the right edge on the left of its line', () => {
    expect(placeDoseLabels([{ x: 290, width: 30 }], 300)).toEqual([{ x: 257, row: 0 }]);
  });
});
