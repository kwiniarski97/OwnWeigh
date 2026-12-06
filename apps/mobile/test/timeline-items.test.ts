import { describe, expect, it } from 'vitest';
import { buildItems } from '../src/features/timeline/items';

const o = 'owner';
const row = { ownerId: o, deletedAt: null };

describe('buildItems', () => {
  it('merges measurements at the same measuredAt and skips deleted rows', () => {
    const items = buildItems({
      weights: [
        { ...row, id: 'w1', measuredAt: 10, weightKg: 90, note: null },
        { ...row, id: 'w2', measuredAt: 11, weightKg: 91, note: null, deletedAt: 1 },
      ],
      measurements: [
        { ...row, id: 'm1', typeId: 't1', measuredAt: 20, valueCm: 80 },
        { ...row, id: 'm2', typeId: 't2', measuredAt: 20, valueCm: 100 },
        { ...row, id: 'm3', typeId: 't1', measuredAt: 30, valueCm: 79 },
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
    expect(merged.entity).toBe('measurement_entries');
    expect(merged.summary.values).toHaveLength(2);
  });
});
