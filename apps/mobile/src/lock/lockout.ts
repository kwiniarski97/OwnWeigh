export type Attempts = { failures: number; lockedUntil: number };

export const NO_ATTEMPTS: Attempts = { failures: 0, lockedUntil: 0 };
export const FREE_ATTEMPTS = 5;
export const BASE_DELAY_MS = 30_000;
export const MAX_DELAY_MS = 3_600_000;

export function recordFailure(a: Attempts, now: number): Attempts {
  const failures = a.failures + 1;
  if (failures < FREE_ATTEMPTS) return { failures, lockedUntil: a.lockedUntil };
  const exponent = Math.min(failures - FREE_ATTEMPTS, 20);
  const delay = Math.min(BASE_DELAY_MS * 2 ** exponent, MAX_DELAY_MS);
  return { failures, lockedUntil: now + delay };
}

// Capped so a clock set far back cannot lock the user out for longer than the maximum delay.
export function retryAfterMs(a: Attempts, now: number): number {
  return Math.max(0, Math.min(a.lockedUntil - now, MAX_DELAY_MS));
}

export function parseAttempts(raw: string | null): Attempts {
  if (!raw) return NO_ATTEMPTS;
  try {
    const v = JSON.parse(raw) as { failures?: unknown; lockedUntil?: unknown } | null;
    if (
      typeof v?.failures === 'number' &&
      typeof v.lockedUntil === 'number' &&
      Number.isFinite(v.failures) &&
      Number.isFinite(v.lockedUntil) &&
      v.failures >= 0
    ) {
      return { failures: v.failures, lockedUntil: v.lockedUntil };
    }
  } catch {
    // fall through
  }
  return NO_ATTEMPTS;
}
