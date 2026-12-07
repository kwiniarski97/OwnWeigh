import { FadeInDown } from 'react-native-reanimated';
import { useMotion } from './motion';
import { springs } from './springs';

/** Reanimated `entering` for cards and sheets: fade up on springs.gentle, or none when motion is reduced. */
export function useEntering(): ReturnType<typeof FadeInDown.springify> | undefined {
  const { reduced } = useMotion();
  if (reduced) return undefined;
  const { damping, stiffness, mass } = springs.gentle;
  return FadeInDown.springify().damping(damping).stiffness(stiffness).mass(mass);
}
