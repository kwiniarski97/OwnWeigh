import { useMemo } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useFont } from '@shopify/react-native-skia';
import { CartesianChart, Line, Scatter } from 'victory-native';
import type { Point } from '@ow/shared';
import rubikRegular from '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf';
import { useTranslation } from 'react-i18next';
import { formatCm, formatDayMonthShort, formatDecimal } from '../../i18n/format';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';

const HEIGHT = 220;
const DAY_MS = 86_400_000;

/** One body measurement over time (cm) as a line with dots. */
export function MeasurementChart({
  points,
  from,
  now,
  name,
}: {
  points: Point[];
  from: number | null;
  now: number;
  name: string;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const font = useFont(rubikRegular, 11);

  const model = useMemo(() => {
    const data = points.map((p) => ({ t: p.t, value: p.v }));
    const vs = points.map((p) => p.v);
    const start = from ?? points[0]?.t ?? now;
    return {
      data,
      lo: vs.length > 0 ? Math.floor(Math.min(...vs) - 1) : 0,
      hi: vs.length > 0 ? Math.ceil(Math.max(...vs) + 1) : 1,
      x0: start < now ? start : now - DAY_MS,
      x1: start < now ? now : now + DAY_MS,
    };
  }, [points, from, now]);

  if (points.length === 0) {
    return (
      <View style={{ height: HEIGHT / 2, alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('charts.noMeasurementsInRange')}
        </Text>
      </View>
    );
  }
  const animate = reduced ? undefined : ({ type: 'spring', ...spring('gentle') } as const);
  const last = points[points.length - 1];

  return (
    <View
      style={{ height: HEIGHT }}
      accessible
      accessibilityLabel={t('charts.measurementSummary', {
        name,
        count: points.length,
        last: formatCm(last.v),
      })}
    >
      <CartesianChart
        data={model.data}
        xKey="t"
        yKeys={['value']}
        domain={{ x: [model.x0, model.x1], y: [model.lo, model.hi] }}
        domainPadding={{ left: 8, right: 8, top: 8, bottom: 8 }}
        axisOptions={{
          font,
          tickCount: { x: 4, y: 5 },
          labelColor: theme.colors.onSurfaceVariant,
          lineColor: theme.colors.outlineVariant,
          formatXLabel: (v) => formatDayMonthShort(new Date(Number(v))),
          formatYLabel: (v) => formatDecimal(Number(v), model.hi - model.lo <= 6 ? 1 : 0),
        }}
      >
        {({ points: pts }) => (
          <>
            <Line
              points={pts.value}
              color={theme.colors.primary}
              strokeWidth={3}
              curveType="natural"
              animate={animate}
            />
            <Scatter
              points={pts.value}
              radius={3.5}
              color={theme.colors.primary}
              animate={animate}
            />
          </>
        )}
      </CartesianChart>
    </View>
  );
}
