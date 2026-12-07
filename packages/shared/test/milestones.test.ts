import { describe, expect, it } from 'vitest';
import { newMilestones, reachedMilestones } from '../src/index';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 7);
const base = { startWeightKg: 100, goalWeightKg: 80, currentKg: null, firstShotAt: null, now };
const ids = (m: { id: string }[]) => m.map((x) => x.id);

describe('reachedMilestones', () => {
  it('gives every 5 kg step lost so far', () => {
    const r = reachedMilestones({ ...base, currentKg: 89.6 });
    expect(r).toEqual([
      { id: 'kg_lost:5', kind: 'kg_lost', kg: 5 },
      { id: 'kg_lost:10', kind: 'kg_lost', kg: 10 },
    ]);
  });

  it('gives nothing for a gain or no weight', () => {
    expect(reachedMilestones({ ...base, currentKg: 101 })).toEqual([]);
    expect(reachedMilestones(base)).toEqual([]);
  });

  it('rounds the loss to 0.1 kg so float error cannot drop a step', () => {
    expect(64.1 - 59.1).toBeLessThan(5);
    const r = reachedMilestones({
      ...base,
      startWeightKg: 64.1,
      goalWeightKg: 50,
      currentKg: 59.1,
    });
    expect(ids(r)).toEqual(['kg_lost:5']);
  });

  it('reaches the goal when current is at or under it', () => {
    expect(ids(reachedMilestones({ ...base, currentKg: 80 }))).toContain('goal_reached');
    expect(ids(reachedMilestones({ ...base, currentKg: 80.1 }))).not.toContain('goal_reached');
  });

  it('never reaches the goal when goal is not below the start', () => {
    const r = reachedMilestones({ ...base, startWeightKg: 80, goalWeightKg: 80, currentKg: 80 });
    expect(ids(r)).not.toContain('goal_reached');
  });

  it('first_month needs 30 days since the first shot', () => {
    expect(ids(reachedMilestones({ ...base, firstShotAt: now - 29 * DAY }))).toEqual([]);
    expect(ids(reachedMilestones({ ...base, firstShotAt: now - 30 * DAY }))).toEqual([
      'first_month',
    ]);
  });
});

describe('newMilestones', () => {
  it('filters out the seen ones', () => {
    const reached = reachedMilestones({ ...base, currentKg: 89.6 });
    expect(ids(newMilestones(reached, ['kg_lost:5']))).toEqual(['kg_lost:10']);
    expect(newMilestones(reached, ['kg_lost:5', 'kg_lost:10'])).toEqual([]);
  });
});
