import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { Canvas, Circle, Group, Line, Path, Skia, rect, vec } from '@shopify/react-native-skia';
import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useMotion } from '../theme/motion';
import { useAppTheme } from '../theme/theme';
import { wavyPath } from './shapes';

type Props = { progress: number; width: number; accessibilityLabel: string };

const HEIGHT = 18;
const STROKE = 4;
const DOT = 3.5;
const AMPLITUDE = 3.2;
const WAVELENGTH = 14;
const PHASE_MS = 6000;

/**
 * Wavy line from start weight to goal: wave up to the progress, flat track after it.
 *
 * The wave is built once, one wavelength longer than the line, and slid sideways inside a clip
 * on the UI thread (one wavelength per 6 s), so no path is rebuilt per frame. The clip width is
 * the progress, which springs when it changes. Round caps are re-drawn as dots at the clip ends
 * because a clip cuts them off. With reduced motion the wave stays still and progress jumps.
 */
export function WavyProgress({ progress, width, accessibilityLabel }: Props) {
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  // Room for the round caps and the goal dot at both ends.
  const inner = width - STROKE - DOT * 2;
  const target = Math.min(Math.max(progress, 0), 1);

  const wave = useMemo(
    () =>
      Skia.Path.MakeFromSVGString(
        wavyPath(inner + WAVELENGTH, HEIGHT, AMPLITUDE, WAVELENGTH, 0, 1),
      ),
    [inner],
  );

  const p = useSharedValue(target);
  const phase = useSharedValue(0);

  useEffect(() => {
    p.value = reduced ? target : withSpring(target, spring('gentle'));
    // `spring` is rebuilt every render; it only depends on `reduced`.
  }, [target, reduced, p]);

  useEffect(() => {
    cancelAnimation(phase);
    phase.value = 0;
    if (!reduced) {
      phase.value = withRepeat(
        withTiming(1, { duration: PHASE_MS, easing: Easing.linear }),
        -1,
        false,
      );
    }
    return () => cancelAnimation(phase);
  }, [reduced, phase]);

  const clip = useDerivedValue(() =>
    rect(-STROKE, 0, inner * Math.max(p.value, 0) + STROKE, HEIGHT),
  );
  const shift = useDerivedValue(() => [{ translateX: -phase.value * WAVELENGTH }]);
  // Called from derived values, which run on the UI runtime: it must be a worklet itself.
  const waveY = (x: number, ph: number) => {
    'worklet';
    return HEIGHT / 2 + AMPLITUDE * Math.sin((2 * Math.PI * (x + ph * WAVELENGTH)) / WAVELENGTH);
  };
  const startCy = useDerivedValue(() => waveY(0, phase.value));
  const endCx = useDerivedValue(() => inner * Math.max(p.value, 0));
  const endCy = useDerivedValue(() => waveY(inner * Math.max(p.value, 0), phase.value));
  const capOpacity = useDerivedValue(() => (p.value > 0.001 ? 1 : 0));
  const trackFrom = useDerivedValue(() => vec(Math.min(inner * p.value + 8, inner), HEIGHT / 2));
  const trackTo = vec(inner, HEIGHT / 2);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      testID="wavy-progress"
    >
      <Canvas style={{ width, height: HEIGHT }}>
        <Group transform={[{ translateX: STROKE / 2 }]}>
          <Line
            p1={trackFrom}
            p2={trackTo}
            style="stroke"
            strokeWidth={STROKE}
            strokeCap="round"
            color={theme.colors.primary}
            opacity={0.25}
          />
          {wave ? (
            <Group clip={clip}>
              <Group transform={shift}>
                <Path
                  path={wave}
                  style="stroke"
                  strokeWidth={STROKE}
                  strokeCap="round"
                  color={theme.colors.primary}
                />
              </Group>
            </Group>
          ) : null}
          <Circle
            cx={0}
            cy={startCy}
            r={STROKE / 2}
            color={theme.colors.primary}
            opacity={capOpacity}
          />
          <Circle
            cx={endCx}
            cy={endCy}
            r={STROKE / 2}
            color={theme.colors.primary}
            opacity={capOpacity}
          />
        </Group>
        <Circle cx={width - DOT} cy={HEIGHT / 2} r={DOT} color={theme.colors.primary} />
      </Canvas>
    </View>
  );
}
