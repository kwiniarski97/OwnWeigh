// Pure rules of the bottom sheet, so vitest can check them without a native runtime.

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, stable(o[k])]),
    );
  }
  return v;
}

/** Whether a form's values differ from the ones it opened with (plain data only). */
export function isFormDirty(initial: unknown, current: unknown): boolean {
  return JSON.stringify(stable(initial)) !== JSON.stringify(stable(current));
}

/** How far a form with changes moves per dp of finger travel: enough to feel, not to look closable. */
const DIRTY_RESISTANCE = 0.3;

/** Sheet offset for a finger dragged `translation` dp down its handle (negative = up). */
export function dragOffset(translation: number, dirty: boolean): number {
  const down = Math.max(0, translation);
  return dirty ? down * DIRTY_RESISTANCE : down;
}

/** Downward speed, in dp/s, that closes the sheet however short the drag. */
const FLING_VELOCITY = 1000;

/**
 * What a released drag asks for. 'close' only asks: a sheet with changes still confirms first.
 * `translation` is the raw finger travel, so a resisted sheet answers the same gesture the same way.
 */
export function releaseAction(drag: {
  translation: number;
  velocity: number;
  height: number;
}): 'close' | 'stay' {
  if (drag.velocity <= -FLING_VELOCITY) return 'stay';
  if (drag.velocity >= FLING_VELOCITY) return 'close';
  return drag.translation > drag.height / 4 ? 'close' : 'stay';
}
