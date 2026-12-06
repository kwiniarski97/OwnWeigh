import { describe, expect, it } from 'vitest';
import { buildReminderPlan } from '../src/reminders/plan';

process.env.TZ = 'Europe/Warsaw';

const me = 'me';
const sunday18 = { type: 'weekly', weekday: 7, time: '18:00' } as const;
const med = (over: Record<string, unknown> = {}) => ({
  id: 'm1',
  ownerId: me,
  name: 'Ozempic',
  schedule: sunday18,
  startedOn: '2026-11-01',
  active: true,
  doseMg: 0.5,
  ...over,
});
const local = (m: number, d: number, h = 0, min = 0) => new Date(2026, m - 1, d, h, min);
const wed = local(12, 9, 12, 0);

function plan(over: Record<string, unknown> = {}) {
  return buildReminderPlan({
    me,
    medications: [med()],
    shotsByMed: {},
    rules: [],
    now: wed,
    ...over,
  });
}

describe('buildReminderPlan', () => {
  it('runs in Europe/Warsaw', () => {
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120);
  });

  it('plans a shot and a follow-up for each of the next 10 slots', () => {
    const items = plan();
    expect(items[0]).toMatchObject({
      kind: 'shot',
      at: local(12, 13, 18),
      url: '/log/shot?medicationId=m1',
    });
    expect(items[1]).toMatchObject({ kind: 'shot_follow_up', at: local(12, 13, 22) });
    expect(items.filter((i) => i.kind === 'shot')).toHaveLength(10);
    expect(items.filter((i) => i.kind === 'shot_follow_up')).toHaveLength(10);
    expect(items[0].params).toMatchObject({ name: 'Ozempic', doseMg: '0.5' });
  });

  it('skips a slot already satisfied by a shot', () => {
    const items = plan({ shotsByMed: { m1: [{ takenAt: local(12, 12, 10).getTime() }] } });
    expect(items.some((i) => i.at.getTime() === local(12, 13, 18).getTime())).toBe(false);
    expect(items[0]).toMatchObject({ kind: 'shot', at: local(12, 20, 18) });
    expect(items.filter((i) => i.kind === 'shot')).toHaveLength(10);
  });

  it('keeps the follow-up of an overdue slot that is still ahead', () => {
    const items = plan({ now: local(12, 13, 19) });
    expect(items[0]).toMatchObject({ kind: 'shot_follow_up', at: local(12, 13, 22) });
    expect(
      items.some((i) => i.kind === 'shot' && i.at.getTime() === local(12, 13, 18).getTime()),
    ).toBe(false);
  });

  it('drops the follow-up once it has passed', () => {
    const items = plan({ now: local(12, 13, 23) });
    expect(items[0]).toMatchObject({ kind: 'shot', at: local(12, 20, 18) });
  });

  it('starts at the medication start date', () => {
    const items = plan({ medications: [med({ startedOn: '2026-12-14' })] });
    expect(items[0]).toMatchObject({ kind: 'shot', at: local(12, 20, 18) });
  });

  it('ignores inactive and other people medications', () => {
    expect(plan({ medications: [med({ active: false })] })).toEqual([]);
    expect(plan({ medications: [med({ ownerId: 'someone-else' })] })).toEqual([]);
  });

  it('plans enabled rules only, own only', () => {
    const rule = (over: Record<string, unknown>) => ({
      id: 'r1',
      ownerId: me,
      kind: 'weigh_in',
      enabled: true,
      schedule: { type: 'every_n_days', n: 2, anchorDate: '2026-12-01', time: '07:30' },
      ...over,
    });
    const items = plan({
      medications: [],
      rules: [
        rule({}),
        rule({ id: 'r2', kind: 'measurement', enabled: false }),
        rule({ id: 'r3', ownerId: 'x' }),
      ],
    });
    expect(items).toHaveLength(10);
    expect(items.every((i) => i.kind === 'weigh_in' && i.url === '/log/weight')).toBe(true);
    expect(items[0].at).toEqual(local(12, 11, 7, 30));
    const m = plan({ medications: [], rules: [rule({ kind: 'measurement' })] });
    expect(m[0]).toMatchObject({ kind: 'measurement', url: '/log/measurements' });
  });

  it('keeps 18:00 local across the DST change', () => {
    const items = plan({
      now: local(10, 20, 12),
      medications: [med({ startedOn: '2026-01-01' })],
    });
    const shots = items.filter((i) => i.kind === 'shot');
    expect(shots[0].at).toEqual(local(10, 25, 18));
    expect(shots[1].at).toEqual(local(11, 1, 18));
  });

  it('gives unique ids', () => {
    const items = plan({
      medications: [med(), med({ id: 'm2' })],
      rules: [
        {
          id: 'r1',
          ownerId: me,
          kind: 'weigh_in',
          enabled: true,
          schedule: sunday18,
        },
      ],
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(items[0].id).toBe(`shot:m1:${local(12, 13, 18).getTime()}`);
  });
});
