import { describe, expect, it } from 'vitest';
import { doseSteps, emaTrend, relativeSeries, sideEffectsByWeek } from '../src/index';

const DAY = 86_400_000;

describe('emaTrend', () => {
  it('moves halfway after one half-life', () => {
    const r = emaTrend([
      { t: 0, v: 100 },
      { t: 7 * DAY, v: 98 },
    ]);
    expect(r[0]).toEqual({ t: 0, v: 100 });
    expect(r[1]!.v).toBeCloseTo(99, 10);
  });

  it('keeps the previous trend for duplicates at the same time', () => {
    const r = emaTrend([
      { t: 0, v: 100 },
      { t: 0, v: 90 },
    ]);
    expect(r[1]!.v).toBe(100);
  });

  it('sorts by time and handles empty input', () => {
    expect(emaTrend([])).toEqual([]);
    const r = emaTrend([
      { t: 7 * DAY, v: 98 },
      { t: 0, v: 100 },
    ]);
    expect(r.map((p) => p.t)).toEqual([0, 7 * DAY]);
  });
});

describe('relativeSeries', () => {
  it('pct is the share lost from start', () => {
    expect(relativeSeries([{ t: 1, v: 90 }], 100, 'pct')[0]!.v).toBe(10);
  });
  it('kg is the amount lost from start', () => {
    expect(relativeSeries([{ t: 1, v: 90 }], 100, 'kg')).toEqual([{ t: 1, v: 10 }]);
  });
});

describe('relativeSeries guard', () => {
  it('returns nothing for pct with a non-positive start weight', () => {
    expect(relativeSeries([{ t: 1, v: 90 }], 0, 'pct')).toEqual([]);
  });
});

describe('sideEffectsByWeek', () => {
  it('groups Monday to Sunday in local time', () => {
    const sun = new Date(2026, 2, 29, 23, 30).getTime(); // Sunday, DST day
    const mon = new Date(2026, 2, 30, 0, 10).getTime();
    const wed = new Date(2026, 2, 30 + 2, 12).getTime();
    const r = sideEffectsByWeek([
      { at: wed, severity: 3 },
      { at: sun, severity: 1 },
      { at: mon, severity: 2 },
    ]);
    expect(r).toEqual([
      { weekStart: new Date(2026, 2, 23).getTime(), count: 1, maxSeverity: 1 },
      { weekStart: new Date(2026, 2, 30).getTime(), count: 2, maxSeverity: 3 },
    ]);
  });
  it('is empty for no items', () => {
    expect(sideEffectsByWeek([])).toEqual([]);
  });
});

describe('doseSteps', () => {
  const changes = [
    { id: 'b', doseMg: 5, effectiveFrom: 30 * DAY },
    { id: 'a', doseMg: 2.5, effectiveFrom: 0 },
    { id: 'c', doseMg: 7.5, effectiveFrom: 60 * DAY },
  ];
  it('starts with the dose in effect at from, then a point per change in range', () => {
    expect(doseSteps(changes, 10 * DAY, 70 * DAY)).toEqual([
      { t: 10 * DAY, v: 2.5 },
      { t: 30 * DAY, v: 5 },
      { t: 60 * DAY, v: 7.5 },
    ]);
  });
  it('has no starting point before the first dose', () => {
    expect(doseSteps(changes, -5 * DAY, 10 * DAY)).toEqual([{ t: 0, v: 2.5 }]);
  });
  it('on a tie the higher id wins at from and is the last point in the range', () => {
    const tie = [
      { id: '01-new', doseMg: 5, effectiveFrom: 10 },
      { id: '00-old', doseMg: 2.5, effectiveFrom: 10 },
    ];
    expect(doseSteps(tie, 20, 30)).toEqual([{ t: 20, v: 5 }]);
    expect(doseSteps([...tie].reverse(), 20, 30)).toEqual([{ t: 20, v: 5 }]);
    expect(doseSteps(tie, 0, 30).at(-1)).toEqual({ t: 10, v: 5 });
  });
  it('is empty without changes', () => {
    expect(doseSteps([], 0, 10)).toEqual([]);
  });
});
