import { Fragment, useMemo } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useFont } from '@shopify/react-native-skia';
import { CartesianChart, Line, Scatter, type PointsArray } from 'victory-native';
import rubikRegular from '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf';
import { useTranslation } from 'react-i18next';
import { formatDayMonthShort, formatDecimal } from '../../i18n/format';
import { useMotion } from '../../theme/motion';
import { useAppTheme } from '../../theme/theme';

const HEIGHT = 220;
const DAY_MS = 86_400_000;

type Row = { t: number; y: number | null };

export type MeasurementSeries = { typeId: string; name: string; color: string };

/** Body measurements over time (cm): one line with dots per series, on a shared axis. */
export function MeasurementChart({
  rows,
  series,
  from,
  now,
  summaryLabel,
}: {
  rows: Record<string, number | null>[];
  series: MeasurementSeries[];
  from: number | null;
  now: number;
  summaryLabel: string;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const font = useFont(rubikRegular, 11);
  // Series are dynamic (one per type id); the chart's key types are static, so they are widened here.
  const yKeys = useMemo(() => series.map((s) => s.typeId) as unknown as ['y'], [series]);

  const model = useMemo(() => {
    const vs = rows.flatMap((r) =>
      series.map((s) => r[s.typeId]).filter((v): v is number => typeof v === 'number'),
    );
    const start = from ?? rows[0]?.t ?? now;
    return {
      lo: vs.length > 0 ? Math.floor(Math.min(...vs) - 1) : 0,
      hi: vs.length > 0 ? Math.ceil(Math.max(...vs) + 1) : 1,
      x0: start < now ? start : now - DAY_MS,
      x1: start < now ? now : now + DAY_MS,
    };
  }, [rows, series, from, now]);

  if (rows.length === 0) {
    return (
      <View style={{ height: HEIGHT / 2, alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('charts.noMeasurementsInRange')}
        </Text>
      </View>
    );
  }
  const animate = reduced ? undefined : ({ type: 'spring', ...spring('gentle') } as const);

  return (
    <View style={{ height: HEIGHT }} accessible accessibilityLabel={summaryLabel}>
      <CartesianChart<Row, 't', 'y'>
        data={rows as Row[]}
        xKey="t"
        yKeys={yKeys}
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
        {({ points }) => {
          const pts = points as unknown as Record<string, PointsArray>;
          return (
            <>
              {series.map((s) => (
                <Fragment key={s.typeId}>
                  <Line
                    points={pts[s.typeId]}
                    color={s.color}
                    strokeWidth={3}
                    curveType="natural"
                    connectMissingData
                    animate={animate}
                  />
                  <Scatter points={pts[s.typeId]} radius={3.5} color={s.color} animate={animate} />
                </Fragment>
              ))}
            </>
          );
        }}
      </CartesianChart>
    </View>
  );
}
