import { describe, expect, it } from 'vitest';
import { locksOnBackground, shouldLockOnReturn } from '../src/lock/auto-lock';
import {
  MAX_DELAY_MS,
  NO_ATTEMPTS,
  parseAttempts,
  recordFailure,
  retryAfterMs,
  type Attempts,
} from '../src/lock/lockout';

function failN(n: number, now = 0): Attempts {
  let a = NO_ATTEMPTS;
  for (let i = 0; i < n; i++) a = recordFailure(a, now);
  return a;
}

describe('lockout', () => {
  it('four failures leave no delay', () => {
    expect(retryAfterMs(failN(4), 0)).toBe(0);
  });
  it('the 5th failure gives 30 s, then 60 s and 120 s', () => {
    expect(retryAfterMs(failN(5), 0)).toBe(30_000);
    expect(retryAfterMs(failN(6), 0)).toBe(60_000);
    expect(retryAfterMs(failN(7), 0)).toBe(120_000);
  });
  it('the 20th failure is capped at 1 hour', () => {
    expect(retryAfterMs(failN(20), 0)).toBe(MAX_DELAY_MS);
  });
  it('is free again once lockedUntil has passed', () => {
    expect(retryAfterMs(failN(5, 1000), 31_000)).toBe(0);
  });
  it('a clock moved 10 h back reports at most 1 hour', () => {
    const a: Attempts = { failures: 5, lockedUntil: 10 * 3_600_000 };
    expect(retryAfterMs(a, 0)).toBe(MAX_DELAY_MS);
  });
  it('parseAttempts tolerates null and junk', () => {
    expect(parseAttempts(null)).toEqual(NO_ATTEMPTS);
    expect(parseAttempts('{bad')).toEqual(NO_ATTEMPTS);
    expect(parseAttempts('{"failures":"x"}')).toEqual(NO_ATTEMPTS);
  });
  it('parseAttempts reads a valid value', () => {
    expect(parseAttempts('{"failures":6,"lockedUntil":99}')).toEqual({
      failures: 6,
      lockedUntil: 99,
    });
  });
});

describe('auto-lock', () => {
  it('locks on return after the delay, not before', () => {
    expect(shouldLockOnReturn(1000, 31_000, 30_000)).toBe(true);
    expect(shouldLockOnReturn(1000, 30_999, 30_000)).toBe(false);
  });
  it('locks when the clock went backwards', () => {
    expect(shouldLockOnReturn(5000, 1000, 30_000)).toBe(true);
  });
  it('only the immediate choice locks on the background event', () => {
    expect(locksOnBackground(0)).toBe(true);
    expect(locksOnBackground(30_000)).toBe(false);
  });
});
