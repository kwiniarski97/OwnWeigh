import { describe, expect, it } from 'vitest';
import { nextSlots, slotAtOrAfter, slotBefore } from '../src/index';
import type { Schedule } from '../src/index';

const sunday18: Schedule = { type: 'weekly', weekday: 7, time: '18:00' };

describe('schedule slots', () => {
  it('runs in Europe/Warsaw', () => {
    expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(-120);
  });

  it('weekly slot keeps 18:00 local across DST', () => {
    const spring = nextSlots(sunday18, new Date(2026, 2, 27), 2);
    expect(spring[0]).toEqual(new Date(2026, 2, 29, 18, 0));
    expect(spring[1]).toEqual(new Date(2026, 3, 5, 18, 0));
    expect(spring.map((d) => d.getHours())).toEqual([18, 18]);
    const autumn = nextSlots(sunday18, new Date(2026, 9, 23), 2);
    expect(autumn[0]).toEqual(new Date(2026, 9, 25, 18, 0));
    expect(autumn[1]).toEqual(new Date(2026, 10, 1, 18, 0));
    expect(autumn.map((d) => d.getHours())).toEqual([18, 18]);
  });

  it('slotAtOrAfter exactly at the slot returns that slot', () => {
    const at = new Date(2026, 11, 13, 18, 0);
    expect(slotAtOrAfter(sunday18, at)).toEqual(at);
    expect(slotAtOrAfter(sunday18, new Date(at.getTime() + 1))).toEqual(
      new Date(2026, 11, 20, 18, 0),
    );
  });

  it('slotBefore is strictly before', () => {
    const at = new Date(2026, 11, 13, 18, 0);
    expect(slotBefore(sunday18, at)).toEqual(new Date(2026, 11, 6, 18, 0));
    expect(slotBefore(sunday18, new Date(at.getTime() + 1))).toEqual(at);
  });

  it('weekly Monday works with ISO weekday numbers', () => {
    const mon: Schedule = { type: 'weekly', weekday: 1, time: '08:30' };
    expect(slotAtOrAfter(mon, new Date(2026, 11, 6))).toEqual(new Date(2026, 11, 7, 8, 30));
  });

  it('every_n_days anchors on calendar days, k may be negative', () => {
    const s: Schedule = { type: 'every_n_days', n: 10, anchorDate: '2026-12-01', time: '09:00' };
    expect(slotAtOrAfter(s, new Date(2026, 11, 6))).toEqual(new Date(2026, 11, 11, 9, 0));
    expect(slotAtOrAfter(s, new Date(2026, 10, 25))).toEqual(new Date(2026, 11, 1, 9, 0));
    expect(slotBefore(s, new Date(2026, 11, 1, 9, 0))).toEqual(new Date(2026, 10, 21, 9, 0));
    expect(nextSlots(s, new Date(2026, 11, 6), 3)).toEqual([
      new Date(2026, 11, 11, 9, 0),
      new Date(2026, 11, 21, 9, 0),
      new Date(2026, 11, 31, 9, 0),
    ]);
  });

  it('every_n_days keeps wall-clock time across DST', () => {
    const s: Schedule = { type: 'every_n_days', n: 7, anchorDate: '2026-03-22', time: '18:00' };
    const slots = nextSlots(s, new Date(2026, 2, 23), 2);
    expect(slots[0]).toEqual(new Date(2026, 2, 29, 18, 0));
    expect(slots.map((d) => d.getHours())).toEqual([18, 18]);
  });

  it('nextSlots with count 0 is empty', () => {
    expect(nextSlots(sunday18, new Date(2026, 11, 6), 0)).toEqual([]);
  });
});
