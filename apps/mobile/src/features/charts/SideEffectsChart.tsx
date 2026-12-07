import { useMemo } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useFont } from '@shopify/react-native-skia';
import { Bar, CartesianChart, Line } from 'victory-native';
import rubikRegular from '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf';
import { useTranslation } from 'react-i18next';
import { formatDayMonthShort, formatDecimal } from '../../i18n/format';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';
import type { WeekRow } from './chart-data';

const HEIGHT = 240;

/** Weekly worst side-effect severity (bars, left axis) against the dose in effect (step line, right axis, mg). */
export function SideEffectsChart({ rows, medName }: { rows: WeekRow[]; medName: string | null }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const font = useFont(rubikRegular, 11);

  const doseHi = useMemo(() => {
    const max = Math.max(0, ...rows.map((r) => r.dose ?? 0));
    return max > 0 ? max * 1.25 : 1;
  }, [rows]);

  const hasDose = rows.some((r) => r.dose !== null);
  const animate = reduced ? undefined : ({ type: 'spring', ...spring('gentle') } as const);
  const labelColor = theme.colors.onSurfaceVariant;

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{ height: HEIGHT }}
        accessible
        accessibilityLabel={t('charts.sideEffectsSummary', { count: rows.length })}
      >
        <CartesianChart
          data={rows}
          xKey="t"
          yKeys={['severity', 'dose']}
          domainPadding={{ left: 16, right: 16, top: 8, bottom: 0 }}
          xAxis={{
            font,
            tickCount: 4,
            labelColor,
            lineColor: theme.colors.outlineVariant,
            formatXLabel: (v) => formatDayMonthShort(new Date(Number(v))),
          }}
          yAxis={[
            {
              yKeys: ['severity'],
              axisSide: 'left',
              font,
              domain: [0, 3],
              tickValues: [0, 1, 2, 3],
              labelColor,
              lineColor: theme.colors.outlineVariant,
              formatYLabel: (v) => formatDecimal(Number(v), 0),
            },
            {
              yKeys: ['dose'],
              axisSide: 'right',
              font,
              domain: [0, doseHi],
              tickCount: hasDose ? 4 : 0,
              labelColor: theme.colors.secondary,
              lineWidth: 0,
              formatYLabel: (v) => formatDecimal(Number(v), doseHi <= 6 ? 1 : 0),
            },
          ]}
        >
          {({ points, chartBounds }) => (
            <>
              <Bar
                points={points.severity}
                chartBounds={chartBounds}
                color={theme.colors.tertiary}
                roundedCorners={{ topLeft: 4, topRight: 4 }}
                innerPadding={0.3}
                animate={animate}
              />
              {hasDose ? (
                <Line
                  points={points.dose}
                  color={theme.colors.secondary}
                  strokeWidth={3}
                  curveType="stepAfter"
                  animate={animate}
                />
              ) : null}
            </>
          )}
        </CartesianChart>
      </View>
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
        <LegendDot color={theme.colors.tertiary} label={t('charts.severityLegend')} />
        {hasDose ? (
          <LegendDot
            color={theme.colors.secondary}
            label={t('charts.doseLegend', { name: medName ?? '' })}
          />
        ) : null}
      </View>
    </View>
  );
}

export function LegendDot({ color, label }: { color: string; label: string }) {
  const theme = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
      <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {label}
      </Text>
    </View>
  );
}
