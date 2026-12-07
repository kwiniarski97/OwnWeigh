import { describe, expect, it } from 'vitest';
import type { Milestone } from '@wr/shared';
import { pickMilestone } from '../src/features/today/milestone-pick';
import { makeTestDb } from './helpers/test-db';
import { getSeenMilestones, setSeenMilestones, setKv } from '../src/db/repo';

const kg = (n: number): Milestone => ({ id: `kg_lost:${n}`, kind: 'kg_lost', kg: n });
const goal: Milestone = { id: 'goal_reached', kind: 'goal_reached' };
const month: Milestone = { id: 'first_month', kind: 'first_month' };

describe('pickMilestone', () => {
  it('shows nothing and keeps seen when nothing is new', () => {
    expect(pickMilestone([kg(5)], ['kg_lost:5'])).toEqual({ show: null, seen: ['kg_lost:5'] });
    expect(pickMilestone([], [])).toEqual({ show: null, seen: [] });
  });

  it('prefers goal_reached, then the highest kg_lost, then first_month', () => {
    expect(pickMilestone([kg(5), kg(10), goal, month], []).show).toEqual(goal);
    expect(pickMilestone([kg(5), kg(10), month], []).show).toEqual(kg(10));
    expect(pickMilestone([month], []).show).toEqual(month);
    expect(pickMilestone([kg(5), month], ['kg_lost:5']).show).toEqual(month);
  });

  it('marks all reached ids as seen, so old ones do not pop later', () => {
    const r = pickMilestone([kg(5), kg(10), month], ['x']);
    expect(r.show).toEqual(kg(10));
    expect([...r.seen].sort()).toEqual(['first_month', 'kg_lost:10', 'kg_lost:5', 'x']);
    expect(pickMilestone([kg(5), kg(10), month], r.seen).show).toBeNull();
  });
});

describe('seen milestones in kv', () => {
  it('is empty by default and round-trips', () => {
    const db = makeTestDb();
    expect(getSeenMilestones(db)).toEqual([]);
    setSeenMilestones(db, ['kg_lost:5']);
    expect(getSeenMilestones(db)).toEqual(['kg_lost:5']);
  });

  it('treats malformed values as empty', () => {
    const db = makeTestDb();
    for (const bad of ['not json', '{"a":1}', '[1,2]', 'null']) {
      setKv(db, 'seenMilestones', bad);
      expect(getSeenMilestones(db)).toEqual([]);
    }
  });
});
