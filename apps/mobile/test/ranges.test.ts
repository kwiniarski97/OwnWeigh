import { describe, expect, it } from 'vitest';
import { RANGES, rangeStart } from '../src/features/charts/ranges';

describe('rangeStart', () => {
  it('clamps to the end of a shorter month', () => {
    expect(rangeStart('1M', new Date(2026, 2, 31).getTime())).toBe(new Date(2026, 1, 28).getTime());
  });
  it('goes back 3 and 6 calendar months', () => {
    const now = new Date(2026, 11, 7, 14, 5).getTime();
    expect(rangeStart('3M', now)).toBe(new Date(2026, 8, 7, 14, 5).getTime());
    expect(rangeStart('6M', now)).toBe(new Date(2026, 5, 7, 14, 5).getTime());
  });
  it('ALL has no start', () => {
    expect(rangeStart('ALL', Date.now())).toBeNull();
    expect(RANGES).toEqual(['1M', '3M', '6M', 'ALL']);
  });
});
