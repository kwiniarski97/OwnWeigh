import { describe, expect, it } from 'vitest';
import { currentDose, nextSite, shotStatus, slotSatisfied, SHOT_EARLY_WINDOW_MS } from '../src/index';
import type { Schedule } from '../src/index';

const schedule: Schedule = { type: 'weekly', weekday: 7, time: '18:00' };
const med = { schedule, startedOn: '2026-11-01', active: true };
const at = (m: number, d: number, h = 0, min = 0) => new Date(2026, m - 1, d, h, min);
const shot = (m: number, d: number, h: number) => ({ takenAt: at(m, d, h).getTime() });

describe('slotSatisfied', () => {
  it('counts shots from 48h before the slot until 48h before the next', () => {
    const slot = at(12, 13, 18);
    expect(slotSatisfied(schedule, slot, [shot(12, 11, 18)])).toBe(true);
    expect(slotSatisfied(schedule, slot, [{ takenAt: at(12, 11, 18).getTime() - 1 }])).toBe(false);
    expect(slotSatisfied(schedule, slot, [shot(12, 18, 17)])).toBe(true);
    expect(slotSatisfied(schedule, slot, [shot(12, 18, 18)])).toBe(false);
    expect(slotSatisfied(schedule, slot, [])).toBe(false);
  });
});

describe('shotStatus', () => {
  it('early shot on Saturday satisfies Sunday', () => {
    expect(shotStatus(med, [shot(12, 12, 10)], at(12, 13, 19))).toEqual({
      state: 'upcoming',
      slot: at(12, 20, 18),
    });
  });

  it('no shot after the slot is overdue', () => {
    expect(shotStatus(med, [], at(12, 13, 19))).toEqual({ state: 'overdue', slot: at(12, 13, 18) });
  });

  it('stays overdue until 48h before the next slot', () => {
    expect(shotStatus(med, [], at(12, 17, 10))).toEqual({ state: 'overdue', slot: at(12, 13, 18) });
  });

  it('becomes upcoming at next - 48h', () => {
    expect(shotStatus(med, [], at(12, 18, 18))).toEqual({
      state: 'upcoming',
      slot: at(12, 20, 18),
    });
  });

  it('a late shot satisfies the missed slot', () => {
    expect(shotStatus(med, [shot(12, 14, 10)], at(12, 14, 11))).toEqual({
      state: 'upcoming',
      slot: at(12, 20, 18),
    });
  });

  it('upcoming skips a slot already satisfied by an early shot', () => {
    expect(shotStatus(med, [shot(12, 12, 10), shot(12, 19, 10)], at(12, 19, 11))).toEqual({
      state: 'upcoming',
      slot: at(12, 27, 18),
    });
  });

  it('startedOn after the last slot is not overdue', () => {
    const m = { ...med, startedOn: '2026-12-14' };
    expect(shotStatus(m, [], at(12, 15, 10))).toEqual({ state: 'upcoming', slot: at(12, 20, 18) });
  });

  it('before startedOn the first slot is upcoming', () => {
    const m = { ...med, startedOn: '2026-12-14' };
    expect(shotStatus(m, [], at(12, 1, 10))).toEqual({ state: 'upcoming', slot: at(12, 20, 18) });
  });

  it('slot on the start day counts', () => {
    const m = { ...med, startedOn: '2026-12-13' };
    expect(shotStatus(m, [], at(12, 13, 19))).toEqual({ state: 'overdue', slot: at(12, 13, 18) });
  });

  it('inactive medication has no status', () => {
    expect(shotStatus({ ...med, active: false }, [], at(12, 13, 19))).toEqual({ state: 'none' });
  });
});

describe('nextSite', () => {
  it('starts at abdomen_left and wraps', () => {
    expect(nextSite(null)).toBe('abdomen_left');
    expect(nextSite('abdomen_left')).toBe('abdomen_right');
    expect(nextSite('arm_right')).toBe('abdomen_left');
  });
});

describe('currentDose', () => {
  const changes = [
    { id: 'a', doseMg: 2.5, effectiveFrom: 100 },
    { id: 'b', doseMg: 5, effectiveFrom: 200 },
    { id: 'c', doseMg: 7.5, effectiveFrom: 300, deletedAt: 999 },
    { id: 'd', doseMg: 10, effectiveFrom: 900 },
  ];
  it('on the same effectiveFrom the higher id (created later) wins, whatever the order', () => {
    const tie = [
      { id: '01-new', doseMg: 5, effectiveFrom: 200 },
      { id: '00-old', doseMg: 2.5, effectiveFrom: 200 },
    ];
    expect(currentDose(tie, 500)).toBe(5);
    expect(currentDose([...tie].reverse(), 500)).toBe(5);
  });
  it('picks the latest effective change, ignoring future and deleted', () => {
    expect(currentDose(changes, 500)).toBe(5);
    expect(currentDose(changes, 200)).toBe(5);
    expect(currentDose(changes, 150)).toBe(2.5);
  });
  it('returns null when none apply', () => {
    expect(currentDose(changes, 50)).toBeNull();
    expect(currentDose([], 50)).toBeNull();
  });
});

describe('short intervals (early window clamped to half the interval)', () => {
  const DAY = 86_400_000;
  const daily = (n: number): Schedule => ({
    type: 'every_n_days',
    n,
    anchorDate: '2026-12-01',
    time: '08:00',
  });
  const dmed = (n: number) => ({ schedule: daily(n), startedOn: '2026-12-01', active: true });

  it.each([1, 2])('n=%i: on-time shots on consecutive slots each satisfy their own slot', (n) => {
    const slots = [0, 1, 2].map((k) => at(12, 1 + k * n, 8));
    const shots = slots.map((s) => ({ takenAt: s.getTime() }));
    slots.forEach((s, k) => {
      expect(slotSatisfied(daily(n), s, shots)).toBe(true);
      // without its own shot the slot is not satisfied by its neighbours
      expect(slotSatisfied(daily(n), s, shots.filter((_, j) => j !== k))).toBe(false);
    });
    // the slot after the last shot is not satisfied by it
    expect(slotSatisfied(daily(n), at(12, 1 + 3 * n, 8), shots)).toBe(false);
  });

  it('n=1: a shot up to half a day early counts for the next slot', () => {
    const slot = at(12, 5, 8);
    expect(slotSatisfied(daily(1), slot, [{ takenAt: slot.getTime() - 12 * 3600_000 }])).toBe(true);
    expect(slotSatisfied(daily(1), slot, [{ takenAt: slot.getTime() - 12 * 3600_000 - 1 }])).toBe(
      false,
    );
  });

  it('n=1: overdue after a missed day, upcoming again half a day before the next slot', () => {
    const shots = [{ takenAt: at(12, 1, 8).getTime() }];
    expect(shotStatus(dmed(1), shots, at(12, 2, 9))).toEqual({
      state: 'overdue',
      slot: at(12, 2, 8),
    });
    expect(shotStatus(dmed(1), shots, at(12, 2, 19))).toEqual({
      state: 'overdue',
      slot: at(12, 2, 8),
    });
    expect(shotStatus(dmed(1), shots, at(12, 2, 20))).toEqual({
      state: 'upcoming',
      slot: at(12, 3, 8),
    });
  });

  it('n=2: shots on time keep status upcoming at the next slot with no shift', () => {
    const shots = [at(12, 1, 8), at(12, 3, 8)].map((d) => ({ takenAt: d.getTime() }));
    expect(shotStatus(dmed(2), shots, at(12, 3, 9))).toEqual({
      state: 'upcoming',
      slot: at(12, 5, 8),
    });
    expect(shotStatus(dmed(2), shots.slice(0, 1), at(12, 3, 9))).toEqual({
      state: 'overdue',
      slot: at(12, 3, 8),
    });
  });

  it('works across a DST change (Europe/Warsaw 2027-03-28)', () => {
    const d = (day: number, h: number) => new Date(2027, 2, day, h, 0);
    const sched: Schedule = { type: 'every_n_days', n: 1, anchorDate: '2027-03-25', time: '08:00' };
    const slots = [26, 27, 28, 29].map((day) => d(day, 8));
    const shots = slots.map((s) => ({ takenAt: s.getTime() }));
    slots.forEach((s) => expect(slotSatisfied(sched, s, shots)).toBe(true));
    expect(slotSatisfied(sched, d(30, 8), shots)).toBe(false);
  });

  it('weekly keeps the 48h early window', () => {
    expect(SHOT_EARLY_WINDOW_MS).toBe(48 * 3600_000);
    expect(DAY).toBe(86_400_000);
  });
});
