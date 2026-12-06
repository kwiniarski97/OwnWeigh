import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { springFor, springs, type SpringConfig, type SpringName } from './springs';

export { springs };

export type Motion = { reduced: boolean; spring: (name: SpringName) => SpringConfig };

/** Reduced-motion flag (system setting, live) and spring configs that collapse to 0 ms when reduced. */
export function useMotion(): Motion {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => alive && setReduced(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return { reduced, spring: (name) => springFor(name, reduced) };
}
