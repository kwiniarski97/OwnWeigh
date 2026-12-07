import { useMemo } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useFont } from '@shopify/react-native-skia';
import { CartesianChart, Line } from 'victory-native';
import type { Point } from '@ow/shared';
import rubikRegular from '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf';
import { useTranslation } from 'react-i18next';
import { formatDayMonthShort, formatDecimal } from '../../i18n/format';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';
import { LegendDot } from './SideEffectsChart';

const HEIGHT = 240;
const DAY_MS = 86_400_000;

/** Weight lost since the common start for me and one person who shares, as two lines (kg or %). */
export function ComparisonChart({
  me,
  other,
  otherName,
  mode,
  startT,
  now,
}: {
  me: Point[];
  other: Point[];
  otherName: string;
  mode: 'kg' | 'pct';
  startT: number;
  now: number;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const font = useFont(rubikRegular, 11);

  const model = useMemo(() => {
    const byT = new Map<number, { t: number; me: number | null; other: number | null }>();
    for (const p of me) byT.set(p.t, { t: p.t, me: p.v, other: null });
    for (const p of other) {
      const row = byT.get(p.t) ?? { t: p.t, me: null, other: null };
      row.other = p.v;
      byT.set(p.t, row);
    }
    const data = [...byT.values()].sort((a, b) => a.t - b.t);
    const vs = [...me, ...other].map((p) => p.v);
    const lo = vs.length > 0 ? Math.min(0, Math.floor(Math.min(...vs))) : 0;
    const hi = vs.length > 0 ? Math.max(1, Math.ceil(Math.max(...vs))) : 1;
    return { data, lo, hi };
  }, [me, other]);

  const unit = mode === 'kg' ? t('charts.unitKg') : t('charts.unitPct');
  const x0 = startT < now ? startT : now - DAY_MS;
  const x1 = startT < now ? now : now + DAY_MS;
  const animate = reduced ? undefined : ({ type: 'spring', ...spring('gentle') } as const);
  const describe = (name: string, pts: Point[]) => {
    const last = pts[pts.length - 1];
    if (!last) return name;
    const n = formatDecimal(Math.abs(last.v), 1);
    return `${name}: ${t(last.v >= 0 ? 'charts.lessBy' : 'charts.moreBy', { n, unit })}`;
  };
  const meLabel = describe(t('viewing.me'), me);
  const otherLabel = describe(otherName, other);

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{ height: HEIGHT }}
        accessible
        accessibilityLabel={t('charts.comparisonSummary', { me: meLabel, other: otherLabel })}
      >
        <CartesianChart
          data={model.data}
          xKey="t"
          yKeys={['me', 'other']}
          domain={{ x: [x0, x1], y: [model.lo, model.hi] }}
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
          {({ points }) => (
            <>
              <Line
                points={points.me}
                color={theme.colors.primary}
                strokeWidth={3}
                curveType="linear"
                connectMissingData
                animate={animate}
              />
              <Line
                points={points.other}
                color={theme.colors.tertiary}
                strokeWidth={3}
                curveType="linear"
                connectMissingData
                animate={animate}
              />
            </>
          )}
        </CartesianChart>
      </View>
      <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('charts.comparisonAxis', { unit })}
      </Text>
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
        <LegendDot color={theme.colors.primary} label={meLabel} />
        <LegendDot color={theme.colors.tertiary} label={otherLabel} />
      </View>
    </View>
  );
}
