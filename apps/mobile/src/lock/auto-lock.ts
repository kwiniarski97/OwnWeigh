export const AUTO_LOCK_CHOICES_MS = [0, 30_000, 60_000, 300_000] as const;
export const DEFAULT_AUTO_LOCK_MS = 30_000;

export function locksOnBackground(delayMs: number): boolean {
  return delayMs === 0;
}

// A negative difference means the clock went back; lock rather than trust it.
export function shouldLockOnReturn(backgroundedAt: number, now: number, delayMs: number): boolean {
  const away = now - backgroundedAt;
  return away < 0 || away >= delayMs;
}
