import { Fragment, useMemo } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import {
  DashPathEffect,
  Line as SkLine,
  Text as SkText,
  useFont,
  vec,
} from '@shopify/react-native-skia';
import { CartesianChart, Line, Scatter } from 'victory-native';
import { emaTrend, type Point } from '@ow/shared';
import rubikRegular from '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf';
import { useTranslation } from 'react-i18next';
import { formatDayMonthShort, formatDecimal } from '../../i18n/format';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';
import { BMI_REFERENCE_LINES } from './chart-data';

export type BmiChartProps = {
  /** All live BMI points of the person, any order. */
  bmi: Point[];
  goalBmi: number | null;
  /** Start of the visible range in epoch ms, or null for everything. */
  from: number | null;
  now: number;
};

const HEIGHT = 260;
const DAY_MS = 86_400_000;

/** Raw BMI as dots, its 7-day EMA as a line, WHO threshold lines (labelled) and a dashed goal line. */
export function BmiChart({ bmi, goalBmi, from, now }: BmiChartProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const font = useFont(rubikRegular, 11);

  const model = useMemo(() => {
    const trend = emaTrend(bmi);
    const sortedRaw = [...bmi].sort((a, b) => a.t - b.t);
    const visible = sortedRaw
      .map((p, i) => ({ t: p.t, bmi: p.v, trend: trend[i].v }))
      .filter((p) => (from === null || p.t >= from) && p.t <= now);
    const start = from ?? visible[0]?.t ?? now;
    const ys = visible.flatMap((p) => [p.bmi, p.trend]);
    if (goalBmi !== null) ys.push(goalBmi);
    const lo = Math.floor(Math.min(...ys) - 0.5);
    const hi = Math.ceil(Math.max(...ys) + 0.5);
    const refs = BMI_REFERENCE_LINES.filter((r) => r > lo && r < hi);
    // A single point at `now` would give a zero-width x domain.
    const x0 = start < now ? start : now - DAY_MS;
    const x1 = start < now ? now : now + DAY_MS;
    return { visible, lo, hi, refs, x0, x1 };
  }, [bmi, goalBmi, from, now]);

  if (model.visible.length === 0) {
    return (
      <View style={{ height: HEIGHT / 2, alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('charts.noWeightsInRange')}
        </Text>
      </View>
    );
  }
  const animate = reduced ? undefined : ({ type: 'spring', ...spring('gentle') } as const);
  const current = formatDecimal(model.visible[model.visible.length - 1].bmi, 1);

  return (
    <View
      style={{ height: HEIGHT }}
      accessible
      accessibilityLabel={`${t('charts.bmiSummary', { count: model.visible.length, current })}${
        goalBmi !== null ? ` ${t('charts.bmiGoal')}: ${formatDecimal(goalBmi, 1)}.` : ''
      }`}
    >
      <CartesianChart
        data={model.visible}
        xKey="t"
        yKeys={['bmi', 'trend']}
        domain={{ x: [model.x0, model.x1], y: [model.lo, model.hi] }}
        domainPadding={{ left: 8, right: 8, top: 8, bottom: 8 }}
        axisOptions={{
          font,
          tickCount: { x: 4, y: 5 },
          labelColor: theme.colors.onSurfaceVariant,
          lineColor: theme.colors.outlineVariant,
          formatXLabel: (v) => formatDayMonthShort(new Date(Number(v))),
          formatYLabel: (v) => formatDecimal(Number(v), 0),
        }}
      >
        {({ points, yScale, chartBounds }) => (
          <>
            {model.refs.map((r) => {
              const label = font
                ? `${formatDecimal(r, r % 1 === 0 ? 0 : 1)} · ${t(`charts.bmiWho.${r}`)}`
                : '';
              return (
                <Fragment key={r}>
                  <SkLine
                    p1={vec(chartBounds.left, yScale(r))}
                    p2={vec(chartBounds.right, yScale(r))}
                    color={theme.colors.outlineVariant}
                    strokeWidth={1}
                  />
                  {font ? (
                    <SkText
                      x={chartBounds.right - font.measureText(label).width - 4}
                      y={yScale(r) - 4}
                      text={label}
                      font={font}
                      color={theme.colors.onSurfaceVariant}
                    />
                  ) : null}
                </Fragment>
              );
            })}
            {goalBmi !== null ? (
              <SkLine
                p1={vec(chartBounds.left, yScale(goalBmi))}
                p2={vec(chartBounds.right, yScale(goalBmi))}
                color={theme.colors.tertiary}
                strokeWidth={1.5}
              >
                <DashPathEffect intervals={[8, 6]} />
              </SkLine>
            ) : null}
            <Scatter
              points={points.bmi}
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
