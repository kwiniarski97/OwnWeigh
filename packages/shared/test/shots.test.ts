import { describe, expect, it } from 'vitest';
import { currentDose, nextSite, shotStatus, slotSatisfied } from '../src/index';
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
    { doseMg: 2.5, effectiveFrom: 100 },
    { doseMg: 5, effectiveFrom: 200 },
    { doseMg: 7.5, effectiveFrom: 300, deletedAt: 999 },
    { doseMg: 10, effectiveFrom: 900 },
  ];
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
