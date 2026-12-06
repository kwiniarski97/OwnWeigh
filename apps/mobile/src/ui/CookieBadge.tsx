import { useMemo } from 'react';
import { View } from 'react-native';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/theme';
import { scallopPath } from './shapes';

type Props = { state: 'upcoming'; count: number; unit: 'days' | 'hours' } | { state: 'overdue' };

const SIZE = 88;

/** Scalloped countdown badge for the next shot: days or hours left, or the overdue state. Static for now. */
export function CookieBadge(props: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const path = useMemo(
    () => Skia.Path.MakeFromSVGString(scallopPath(SIZE / 2, SIZE / 2, 43, 37, 9)),
    [],
  );
  const overdue = props.state === 'overdue';
  const label = overdue
    ? t('today.shot.overdueA11y')
    : t('today.shot.badgeA11y', {
        value: `${props.count} ${t(props.unit === 'days' ? 'today.shot.dayUnit' : 'today.shot.hourUnit', { count: props.count })}`,
      });
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}
    >
      <Canvas style={{ position: 'absolute', width: SIZE, height: SIZE }}>
        {path ? (
          <Path
            path={path}
            color={overdue ? theme.colors.errorContainer : theme.colors.tertiaryContainer}
          />
        ) : null}
      </Canvas>
      {props.state === 'upcoming' ? (
        <>
          <Text variant="headlineMedium" style={{ color: theme.colors.onSurface }}>
            {props.count}
          </Text>
          <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t(props.unit === 'days' ? 'today.shot.dayUnit' : 'today.shot.hourUnit', {
              count: props.count,
            })}
          </Text>
        </>
      ) : (
        <Text variant="titleMedium" style={{ color: theme.colors.onErrorContainer }}>
          {t('today.shot.overdueBadge')}
        </Text>
      )}
    </View>
  );
}
