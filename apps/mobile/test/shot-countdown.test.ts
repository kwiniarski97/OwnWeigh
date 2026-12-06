import { describe, expect, it } from 'vitest';
import { shotCountdown } from '../src/features/today/today-model';

const now = new Date(2026, 11, 2, 12, 0);
const at = (h: number) => new Date(now.getTime() + h * 3600_000);

describe('shotCountdown', () => {
  it('counts whole days from 24 h', () => {
    expect(shotCountdown(at(24), now)).toEqual({ unit: 'days', count: 1 });
    expect(shotCountdown(at(80), now)).toEqual({ unit: 'days', count: 3 });
  });
  it('counts hours under a day, at least 1', () => {
    expect(shotCountdown(at(5.2), now)).toEqual({ unit: 'hours', count: 6 });
    expect(shotCountdown(at(0.1), now)).toEqual({ unit: 'hours', count: 1 });
  });
});
