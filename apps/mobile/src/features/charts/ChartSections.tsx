import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { Chip, Text } from 'react-native-paper';
import { and, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useTranslation } from 'react-i18next';
import {
  checkins,
  doseChanges,
  measurementEntries,
  measurementSessions,
  measurementTypes,
  medications,
  profile,
  shots,
  sideEffects,
  weightEntries,
  type AppDb,
} from '../../db/schema';
import { formatCm, formatDate } from '../../i18n/format';
import { useAppTheme } from '../../theme/theme';
import { ButtonGroup } from '../../ui/ButtonGroup';
import { useVisibility } from '../../sync/status';
import {
  buildComparison,
  buildMeasurementRows,
  entriesWithTime,
  chooseMedication,
  comparisonPartner,
  pickMeasurementTypes,
  sideEffectDoseRows,
} from './chart-data';
import { ComparisonChart } from './ComparisonChart';
import { MeasurementChart } from './MeasurementChart';
import { seriesColor } from './series-colors';
import { SideEffectsChart } from './SideEffectsChart';

export function ChartCard({ title, children }: { title: string; children: ReactNode }) {
  const theme = useAppTheme();
  return (
    <View
      style={{
        backgroundColor: theme.colors.elevation.level2,
        borderRadius: 24,
        padding: 16,
        gap: 12,
      }}
    >
      <Text variant="titleMedium">{title}</Text>
      {children}
    </View>
  );
}

type SectionProps = { db: AppDb; ownerId: string; from: number | null; now: number };

function Muted({ text }: { text: string }) {
  const theme = useAppTheme();
  return (
    <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
      {text}
    </Text>
  );
}

function ColorDot({ color }: { color: string }) {
  return <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}

/** The viewed person's body measurements: pick a type, see it over the range. */
export function MeasurementsSection({ db, ownerId, from, now }: SectionProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const [picked, setPicked] = useState<string>('all');
  const typesQ = useLiveQuery(
    db.select().from(measurementTypes).where(eq(measurementTypes.ownerId, ownerId)),
    [ownerId],
  );
  // Two live queries joined in JS: a live query only refreshes on its own table, and a time edit
  // changes only the session.
  const sessionsQ = useLiveQuery(
    db
      .select()
      .from(measurementSessions)
      .where(and(eq(measurementSessions.ownerId, ownerId), isNull(measurementSessions.deletedAt))),
    [ownerId],
  );
  const rawEntriesQ = useLiveQuery(
    db
      .select()
      .from(measurementEntries)
      .where(and(eq(measurementEntries.ownerId, ownerId), isNull(measurementEntries.deletedAt))),
    [ownerId],
  );
  const entries = useMemo(
    () => entriesWithTime(rawEntriesQ.data, sessionsQ.data),
    [rawEntriesQ.data, sessionsQ.data],
  );
  const types = useMemo(
    () => pickMeasurementTypes(typesQ.data, entries, ownerId),
    [typesQ.data, entries, ownerId],
  );
  // A picked type that vanished (archived, deleted) falls back to "all".
  const selected = types.find((x) => x.id === picked);
  const shown = useMemo(() => (selected ? [selected] : types), [selected, types]);
  const rows = useMemo(
    () =>
      buildMeasurementRows(
        entries,
        shown.map((x) => x.id),
        from,
        now,
      ),
    [entries, shown, from, now],
  );
  const loaded = [typesQ, sessionsQ, rawEntriesQ].every(
    (q) => !q.error && q.updatedAt !== undefined,
  );
  if (!loaded) return null;
  const nameOf = (x: { key: string | null; customName: string | null }) =>
    x.key !== null ? t(`measurement.${x.key}`) : (x.customName ?? '');
  const summaryLabel = selected
    ? t('charts.measurementSummary', {
        name: nameOf(selected),
        count: rows.length,
        last: formatCm(rows[rows.length - 1]?.[selected.id] ?? 0),
      })
    : t('charts.measurementsAllSummary', { count: shown.length });

  return (
    <ChartCard title={t('charts.measurementsTitle')}>
      {types.length > 0 ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityLabel={t('charts.measurementTypeLabel')}
            contentContainerStyle={{ gap: 8 }}
          >
            <Chip selected={!selected} showSelectedOverlay onPress={() => setPicked('all')}>
              {t('charts.measurementsAll')}
            </Chip>
            {types.map((x, i) => (
              <Chip
                key={x.id}
                selected={x.id === selected?.id}
                showSelectedOverlay
                onPress={() => setPicked(x.id)}
                icon={() => <ColorDot color={seriesColor(theme, i)} />}
              >
                {nameOf(x)}
              </Chip>
            ))}
          </ScrollView>
          <MeasurementChart
            rows={rows}
            series={shown.map((x) => ({
              typeId: x.id,
              name: nameOf(x),
              color: seriesColor(theme, types.indexOf(x)),
            }))}
            from={from}
            now={now}
            summaryLabel={summaryLabel}
          />
        </>
      ) : (
        <Muted text={t('charts.measurementsEmpty')} />
      )}
    </ChartCard>
  );
}

/** Weekly worst side effect against the dose of one medication. */
export function SideEffectsSection({ db, ownerId, from, now }: SectionProps) {
  const { t } = useTranslation();
  const checkinsQ = useLiveQuery(
    db
      .select({ id: checkins.id, at: checkins.at })
      .from(checkins)
      .where(and(eq(checkins.ownerId, ownerId), isNull(checkins.deletedAt))),
    [ownerId],
  );
  const effectsQ = useLiveQuery(
    db
      .select({ checkinId: sideEffects.checkinId, severity: sideEffects.severity })
      .from(sideEffects)
      .where(and(eq(sideEffects.ownerId, ownerId), isNull(sideEffects.deletedAt))),
    [ownerId],
  );
  const medsQ = useLiveQuery(
    db.select().from(medications).where(eq(medications.ownerId, ownerId)),
    [ownerId],
  );
  const shotsQ = useLiveQuery(
    db
      .select({ medicationId: shots.medicationId, takenAt: shots.takenAt })
      .from(shots)
      .where(and(eq(shots.ownerId, ownerId), isNull(shots.deletedAt))),
    [ownerId],
  );
  const dosesQ = useLiveQuery(
    db
      .select({
        id: doseChanges.id,
        medicationId: doseChanges.medicationId,
        doseMg: doseChanges.doseMg,
        effectiveFrom: doseChanges.effectiveFrom,
      })
      .from(doseChanges)
      .where(and(eq(doseChanges.ownerId, ownerId), isNull(doseChanges.deletedAt))),
    [ownerId],
  );
  const med = useMemo(
    () => chooseMedication(medsQ.data, shotsQ.data, ownerId),
    [medsQ.data, shotsQ.data, ownerId],
  );
  const rows = useMemo(
    () =>
      sideEffectDoseRows(
        checkinsQ.data,
        effectsQ.data,
        dosesQ.data.filter((d) => d.medicationId === med?.id),
        from,
        now,
      ),
    [checkinsQ.data, effectsQ.data, dosesQ.data, med, from, now],
  );
  const loaded = [checkinsQ, effectsQ, medsQ, shotsQ, dosesQ].every(
    (q) => !q.error && q.updatedAt !== undefined,
  );
  if (!loaded) return null;
  return (
    <ChartCard title={t('charts.sideEffectsTitle')}>
      {rows.length > 0 ? (
        <SideEffectsChart rows={rows} medName={med?.name ?? null} />
      ) : (
        <Muted text={t('charts.sideEffectsEmpty')} />
      )}
    </ChartCard>
  );
}

function useWeightsOf(db: AppDb, id: string) {
  return useLiveQuery(
    db
      .select({ t: weightEntries.measuredAt, v: weightEntries.weightKg })
      .from(weightEntries)
      .where(and(eq(weightEntries.ownerId, id), isNull(weightEntries.deletedAt))),
    [id],
  );
}

function useStartOf(db: AppDb, id: string) {
  return useLiveQuery(
    db
      .select({ startDate: profile.startDate })
      .from(profile)
      .where(and(eq(profile.id, id), isNull(profile.deletedAt)))
      .limit(1),
    [id],
  );
}

type ComparisonProps = SectionProps & { viewingId: string };

/** Me against one person who shares their weight, both measured from a common start. */
export function ComparisonSection({ db, ownerId: meId, viewingId, from, now }: ComparisonProps) {
  const { t } = useTranslation();
  const visibility = useVisibility();
  const { candidates, selected } = comparisonPartner(visibility, meId, viewingId);
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<'kg' | 'pct'>('kg');
  const partner =
    candidates.find((c) => c.ownerId === picked) ?? candidates.find((c) => c.ownerId === selected);
  const otherId = partner?.ownerId ?? '';

  const myWeights = useWeightsOf(db, meId);
  const otherWeights = useWeightsOf(db, otherId);
  const myStart = useStartOf(db, meId);
  const otherStart = useStartOf(db, otherId);

  const result = useMemo(
    () =>
      buildComparison(
        { startDate: myStart.data[0]?.startDate ?? null, weights: myWeights.data },
        { startDate: otherStart.data[0]?.startDate ?? null, weights: otherWeights.data },
        from,
        now,
        mode,
      ),
    [myStart.data, myWeights.data, otherStart.data, otherWeights.data, from, now, mode],
  );
  const loaded = [myWeights, otherWeights, myStart, otherStart].every(
    (q) => !q.error && q.updatedAt !== undefined,
  );
  if (!partner || !loaded) return null;

  return (
    <ChartCard title={t('charts.comparisonTitle')}>
      {candidates.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel={t('charts.comparisonPartnerLabel')}
          contentContainerStyle={{ gap: 8 }}
        >
          {candidates.map((c) => (
            <Chip
              key={c.ownerId}
              selected={c.ownerId === partner.ownerId}
              showSelectedOverlay
              onPress={() => setPicked(c.ownerId)}
            >
              {c.displayName}
            </Chip>
          ))}
        </ScrollView>
      ) : null}
      {result ? (
        <>
          <Muted
            text={t('charts.comparisonSince', { date: formatDate(new Date(result.startT)) })}
          />
          <ComparisonChart
            me={result.me}
            other={result.other}
            otherName={partner.displayName}
            mode={mode}
            startT={result.startT}
            now={now}
          />
        </>
      ) : (
        <Muted text={t('charts.comparisonEmpty')} />
      )}
      <ButtonGroup
        label={t('charts.comparisonModeLabel')}
        selectedKey={mode}
        items={(['kg', 'pct'] as const).map((m) => ({
          key: m,
          label: t(m === 'kg' ? 'charts.modeKg' : 'charts.modePct'),
          icon: m === 'kg' ? 'scale-bathroom' : 'percent',
          onPress: () => setMode(m),
        }))}
      />
    </ChartCard>
  );
}
