import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Canvas, Group, Path, Skia, usePathInterpolation } from '@shopify/react-native-skia';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useMotion } from '../theme/motion';
import { useAppTheme } from '../theme/theme';
import { resampleToCommonPath } from './morph';
import { checkPath, scallopPath } from './shapes';

type Props = (
  { state: 'upcoming'; count: number; unit: 'days' | 'hours' } | { state: 'overdue' }
) & {
  /** Increase to play the "shot taken" check. The first value seen on mount never plays. */
  celebrateKey?: number;
};

const SIZE = 88;
const C = SIZE / 2;
const SCALLOP = scallopPath(C, C, 43, 37, 9);
const CHECK = checkPath(C, C, 34);
const ROTATION_MS = 20_000;
const CHECK_HOLD_MS = 1200;
// Called from derived values and animated styles, which run on the UI runtime: it must be a worklet.
const clamp01 = (n: number) => {
  'worklet';
  return Math.min(Math.max(n, 0), 1);
};

/**
 * Scalloped countdown badge for the next shot. While upcoming the lobes turn slowly (one turn per
 * 20 s); overdue it is still. When `celebrateKey` changes the scallop morphs into a check with a
 * bouncy spring, holds 1.2 s, then morphs back to the countdown.
 */
export function CookieBadge(props: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const overdue = props.state === 'overdue';

  const idlePath = useMemo(() => Skia.Path.MakeFromSVGString(SCALLOP), []);
  const [fromPath, toPath] = useMemo(() => {
    const [a, b] = resampleToCommonPath(SCALLOP, CHECK, 200);
    return [
      Skia.Path.MakeFromSVGString(a) ?? Skia.Path.Make(),
      Skia.Path.MakeFromSVGString(b) ?? Skia.Path.Make(),
    ];
  }, []);

  const rotation = useSharedValue(0);
  const progress = useSharedValue(0);
  const [morphing, setMorphing] = useState(false);

  // Continuous lobe rotation: only while upcoming and motion is allowed, never as a reduced-motion loop.
  useEffect(() => {
    cancelAnimation(rotation);
    rotation.value = 0;
    if (!overdue && !reduced) {
      rotation.value = withRepeat(
        withTiming(360, { duration: ROTATION_MS, easing: Easing.linear }),
        -1,
        false,
      );
    }
    return () => cancelAnimation(rotation);
  }, [overdue, reduced, rotation]);

  const morphed = usePathInterpolation(progress, [0, 1], [fromPath, toPath]);
  const transform = useDerivedValue(() => [
    { rotate: (rotation.value * (1 - clamp01(progress.value)) * Math.PI) / 180 },
  ]);
  const fillOpacity = useDerivedValue(() => 1 - clamp01(progress.value * 1.6));
  const strokeOpacity = useDerivedValue(() => clamp01(progress.value * 1.4 - 0.2));
  const textStyle = useAnimatedStyle(() => ({ opacity: 1 - clamp01(progress.value * 1.6) }));

  const lastKey = useRef(props.celebrateKey ?? 0);
  const springRef = useRef(spring);
  springRef.current = spring;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  useEffect(() => {
    const key = props.celebrateKey ?? 0;
    if (key === lastKey.current) return;
    lastKey.current = key;
    const finish = () => setMorphing(false);
    setMorphing(true);
    if (reducedRef.current) progress.value = 1;
    else progress.value = withSpring(1, springRef.current('bouncy'));
    const back = setTimeout(() => {
      if (reducedRef.current) {
        progress.value = 0;
        finish();
        return;
      }
      // Swap back to the idle scallop only once the spring has actually settled.
      progress.value = withSpring(0, springRef.current('bouncy'), (finished) => {
        'worklet';
        if (finished) scheduleOnRN(finish);
      });
    }, CHECK_HOLD_MS);
    return () => clearTimeout(back);
  }, [props.celebrateKey, progress]);
  useEffect(() => () => cancelAnimation(progress), [progress]);

  // Solid tertiary: the badge sits on the shot card's tertiaryContainer and must stand out from it.
  const fill = theme.colors.tertiary;
  const unit = props.state === 'upcoming' ? props.unit : 'days';
  const unitText = t(unit === 'days' ? 'today.shot.dayUnit' : 'today.shot.hourUnit', {
    count: props.state === 'upcoming' ? props.count : 0,
  });
  const label = overdue
    ? t('today.shot.overdueA11y')
    : t('today.shot.badgeA11y', {
        value: `${props.state === 'upcoming' ? props.count : 0} ${unitText}`,
      });
  return (
    <View
      accessible
      accessibilityLabel={label}
      testID="cookie-badge"
      style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}
    >
      <Canvas style={{ position: 'absolute', width: SIZE, height: SIZE }}>
        <Group transform={transform} origin={{ x: C, y: C }}>
          {morphing ? (
            <>
              <Path path={morphed} color={fill} opacity={fillOpacity} />
              <Path
                path={morphed}
                style="stroke"
                strokeWidth={5}
                strokeCap="round"
                strokeJoin="round"
                color={theme.colors.onTertiaryContainer}
                opacity={strokeOpacity}
              />
            </>
          ) : idlePath ? (
            <Path path={idlePath} color={fill} />
          ) : null}
        </Group>
      </Canvas>
      <Animated.View style={[{ alignItems: 'center' }, textStyle]}>
        {props.state === 'upcoming' ? (
          <>
            <Text variant="headlineMedium" style={{ color: theme.colors.onTertiary }}>
              {props.count}
            </Text>
            <Text variant="labelMedium" style={{ color: theme.colors.onTertiary }}>
              {unitText}
            </Text>
          </>
        ) : (
          <Text variant="titleMedium" style={{ color: theme.colors.onTertiary }}>
            {t('today.shot.overdueBadge')}
          </Text>
        )}
      </Animated.View>
    </View>
  );
}
