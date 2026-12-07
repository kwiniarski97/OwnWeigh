import { useEffect, useMemo, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import type { Milestone } from '@wr/shared';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';
import { scallopPath } from '../../ui/shapes';

export const MILESTONE_VISIBLE_MS = 2500;
const SIZE = 36;
const C = SIZE / 2;
const SCALLOP = scallopPath(C, C, 17, 14, 8);

type Props = { milestone: Milestone; onDone: () => void };

/**
 * One short line for a real milestone, with a small scallop that pops in on a bouncy spring. Hides itself after
 * 2.5 s; a tap dismisses it sooner. Under reduced motion there is no pop, only the line.
 */
export function MilestoneReaction({ milestone, onDone }: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const path = useMemo(() => Skia.Path.MakeFromSVGString(SCALLOP), []);
  const scale = useSharedValue(reduced ? 1 : 0.4);

  const springRef = useRef(spring);
  springRef.current = spring;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    scale.value = reduced ? 1 : withSpring(1, springRef.current('bouncy'));
  }, [reduced, scale, milestone.id]);

  useEffect(() => {
    const id = setTimeout(() => doneRef.current(), MILESTONE_VISIBLE_MS);
    return () => clearTimeout(id);
  }, [milestone.id]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const text =
    milestone.kind === 'kg_lost'
      ? t('milestone.kgLost', { kg: milestone.kg })
      : milestone.kind === 'goal_reached'
        ? t('milestone.goalReached')
        : t('milestone.firstMonth');

  return (
    <Pressable
      onPress={() => doneRef.current()}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={text}
      accessibilityHint={t('milestone.dismissHint')}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        paddingRight: 20,
        borderRadius: 28,
        backgroundColor: theme.colors.tertiaryContainer,
      }}
    >
      <Animated.View style={popStyle}>
        <View style={{ width: SIZE, height: SIZE }}>
          <Canvas style={{ width: SIZE, height: SIZE }}>
            {path ? <Path path={path} color={theme.colors.onTertiaryContainer} /> : null}
          </Canvas>
        </View>
      </Animated.View>
      <Text variant="titleMedium" style={{ flex: 1, color: theme.colors.onTertiaryContainer }}>
        {text}
      </Text>
    </Pressable>
  );
}
