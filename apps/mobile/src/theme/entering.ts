import { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useMotion } from './motion';
import { springs } from './springs';

/** Reanimated `entering` for cards and sheets: fade up on springs.gentle, or none when motion is reduced. */
export function useEntering(): ReturnType<typeof FadeInDown.springify> | undefined {
  const { reduced } = useMotion();
  if (reduced) return undefined;
  const { damping, stiffness, mass } = springs.gentle;
  return FadeInDown.springify().damping(damping).stiffness(stiffness).mass(mass);
}

/**
 * Reanimated `layout` to pair with `useEntering`: a view that moves or resizes while its entering
 * animation runs (a banner appearing above it, a button group wrapping after it measures) otherwise
 * keeps its first frame on Fabric and overlaps its neighbours. None when motion is reduced, like
 * `useEntering`, since then nothing animates and plain layout applies.
 */
export function useLayoutTransition(): ReturnType<typeof LinearTransition.springify> | undefined {
  const { reduced } = useMotion();
  if (reduced) return undefined;
  const { damping, stiffness, mass } = springs.gentle;
  return LinearTransition.springify().damping(damping).stiffness(stiffness).mass(mass);
}
