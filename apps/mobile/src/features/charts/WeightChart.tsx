import { useMemo } from 'react';
import { View } from 'react-native';
import {
  DashPathEffect,
  Line as SkLine,
  Text as SkText,
  useFont,
  vec,
} from '@shopify/react-native-skia';
import { CartesianChart, Line, Scatter } from 'victory-native';
import { emaTrend, doseSteps, type Point } from '@wr/shared';
import rubikRegular from '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf';
import { useTranslation } from 'react-i18next';
import { formatDayMonth, formatMg } from '../../i18n/format';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';

export type WeightChartProps = {
  /** All live weights of the person, any order. */
  weights: Point[];
  goalKg: number | null;
  doseChanges: { doseMg: number; effectiveFrom: number }[];
  /** Start of the visible range in epoch ms, or null for everything. */
  from: number | null;
  now: number;
};

const HEIGHT = 260;

/** Raw weights as dots, the 7-day EMA as a line, the goal as a dashed line and dose changes as vertical ticks. */
export function WeightChart({ weights, goalKg, doseChanges, from, now }: WeightChartProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const font = useFont(rubikRegular, 11);

  const model = useMemo(() => {
    const trend = emaTrend(weights);
    const sortedRaw = [...weights].sort((a, b) => a.t - b.t);
    const visible = sortedRaw
      .map((p, i) => ({ t: p.t, weight: p.v, trend: trend[i].v }))
      .filter((p) => (from === null || p.t >= from) && p.t <= now);
    const start = from ?? visible[0]?.t ?? now;
    const ys = visible.flatMap((p) => [p.weight, p.trend]);
    if (goalKg !== null) ys.push(goalKg);
    const lo = Math.floor(Math.min(...ys) - 1);
    const hi = Math.ceil(Math.max(...ys) + 1);
    const doses = doseSteps(doseChanges, start, now).filter((p) => p.t > start);
    return { visible, start, lo, hi, doses };
  }, [weights, goalKg, doseChanges, from, now]);

  if (model.visible.length === 0) return null;
  const animate = reduced ? undefined : ({ type: 'spring', ...spring('gentle') } as const);

  return (
    <View
      style={{ height: HEIGHT }}
      accessible
      accessibilityLabel={t('charts.weightSummary', { count: model.visible.length })}
    >
      <CartesianChart
        data={model.visible}
        xKey="t"
        yKeys={['weight', 'trend']}
        domain={{ x: [model.start, now], y: [model.lo, model.hi] }}
        domainPadding={{ left: 8, right: 8, top: 8, bottom: 8 }}
        axisOptions={{
          font,
          tickCount: { x: 4, y: 5 },
          labelColor: theme.colors.onSurfaceVariant,
          lineColor: theme.colors.outlineVariant,
          formatXLabel: (v) => formatDayMonth(new Date(Number(v))),
          formatYLabel: (v) => String(Math.round(Number(v))),
        }}
      >
        {({ points, xScale, yScale, chartBounds }) => (
          <>
            {model.doses.map((d) => {
              const x = xScale(d.t);
              return (
                <SkLine
                  key={d.t}
                  p1={vec(x, chartBounds.top)}
                  p2={vec(x, chartBounds.bottom)}
                  color={theme.colors.secondary}
                  strokeWidth={1}
                />
              );
            })}
            {model.doses.map((d) => (
              <SkText
                key={`l${d.t}`}
                x={xScale(d.t) + 3}
                y={chartBounds.top + 12}
                text={formatMg(d.v)}
                font={font}
                color={theme.colors.secondary}
              />
            ))}
            {goalKg !== null ? (
              <SkLine
                p1={vec(chartBounds.left, yScale(goalKg))}
                p2={vec(chartBounds.right, yScale(goalKg))}
                color={theme.colors.tertiary}
                strokeWidth={1.5}
              >
                <DashPathEffect intervals={[8, 6]} />
              </SkLine>
            ) : null}
            <Scatter
              points={points.weight}
              radius={3}
              color={theme.colors.onSurfaceVariant}
              opacity={0.6}
              animate={animate}
            />
            <Line
              points={points.trend}
              color={theme.colors.primary}
              strokeWidth={3}
              curveType="natural"
              animate={animate}
            />
          </>
        )}
      </CartesianChart>
    </View>
  );
}
