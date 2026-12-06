export const springs = {
  bouncy: { damping: 12, stiffness: 180, mass: 1 },
  gentle: { damping: 20, stiffness: 120, mass: 1 },
  snappy: { damping: 18, stiffness: 260, mass: 0.8 },
} as const;

export type SpringName = keyof typeof springs;
export type SpringConfig = (typeof springs)[SpringName] | { duration: 0 };

/** The spring config, or an instant 0 ms timing when reduced motion is on. */
export function springFor(name: SpringName, reduced: boolean): SpringConfig {
  return reduced ? { duration: 0 } : springs[name];
}
