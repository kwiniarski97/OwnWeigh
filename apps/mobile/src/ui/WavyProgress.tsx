import { useMemo } from 'react';
import { View } from 'react-native';
import { Canvas, Circle, Group, Path, Skia } from '@shopify/react-native-skia';
import { useAppTheme } from '../theme/theme';
import { wavyPath } from './shapes';

type Props = { progress: number; width: number; accessibilityLabel: string };

const HEIGHT = 18;
const STROKE = 4;
const DOT = 3.5;

/** Wavy line from start weight to goal: wave up to the progress, flat track after it. Static for now. */
export function WavyProgress({ progress, width, accessibilityLabel }: Props) {
  const theme = useAppTheme();
  // Room for the round caps and the goal dot at both ends.
  const inner = width - STROKE - DOT * 2;
  const p = Math.min(Math.max(progress, 0), 1);
  const { wave, track } = useMemo(
    () => ({
      wave: Skia.Path.MakeFromSVGString(wavyPath(inner * p, HEIGHT, 3.2, 14, 0, 1)),
      track: Skia.Path.MakeFromSVGString(
        `M${Math.min(inner * p + 8, inner)} ${HEIGHT / 2} L${inner} ${HEIGHT / 2}`,
      ),
    }),
    [inner, p],
  );
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel}>
      <Canvas style={{ width, height: HEIGHT }}>
        <Group transform={[{ translateX: STROKE / 2 }]}>
          {track ? (
            <Path
              path={track}
              style="stroke"
              strokeWidth={STROKE}
              strokeCap="round"
              color={theme.colors.primary}
              opacity={0.25}
            />
          ) : null}
          {wave && p > 0 ? (
            <Path
              path={wave}
              style="stroke"
              strokeWidth={STROKE}
              strokeCap="round"
              color={theme.colors.primary}
            />
          ) : null}
        </Group>
        <Circle cx={width - DOT} cy={HEIGHT / 2} r={DOT} color={theme.colors.primary} />
      </Canvas>
    </View>
  );
}
