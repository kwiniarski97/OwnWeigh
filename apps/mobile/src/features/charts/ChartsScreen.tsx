import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { and, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { isDevBuild } from '../../config';
import { doseChanges, medications, profile, weightEntries, type AppDb } from '../../db/schema';
import { useAppTheme } from '../../theme/theme';
import { ButtonGroup } from '../../ui/ButtonGroup';
import { EmptyState } from '../../ui/EmptyState';
import { useNow } from '../today/use-now';
import { useViewingPerson } from '../viewing/ViewingPersonContext';
import { seedWeights } from './dev-seed';
import { RANGES, rangeStart, type Range } from './ranges';
import { WeightChart } from './WeightChart';
import { BmiChart } from './BmiChart';
import { formatDecimal } from '../../i18n/format';
import {
  ChartCard,
  ComparisonSection,
  MeasurementsSection,
  SideEffectsSection,
} from './ChartSections';
import { PersonSwitcher } from '../../ui/PersonSwitcher';
import { useVisibility } from '../../sync/status';
import { bmiOf, bmiPoints, comparisonPartner, latestBmi } from './chart-data';

function ChartsContent({ db, ownerId, isMe }: { db: AppDb; ownerId: string; isMe: boolean }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const now = useNow().getTime();
  const { account } = useSession();
  const meId = account?.userId ?? '';
  const visibility = useVisibility();
  const showComparison =
    meId !== '' && comparisonPartner(visibility, meId, ownerId).selected !== null;
  const [range, setRange] = useState<Range>('3M');

  const weightsQ = useLiveQuery(
    db
      .select({ t: weightEntries.measuredAt, v: weightEntries.weightKg })
      .from(weightEntries)
      .where(and(eq(weightEntries.ownerId, ownerId), isNull(weightEntries.deletedAt))),
    [ownerId],
  );
  const profileQ = useLiveQuery(
    db
      .select({ goal: profile.goalWeightKg, heightCm: profile.heightCm })
      .from(profile)
      .where(and(eq(profile.id, ownerId), isNull(profile.deletedAt)))
      .limit(1),
    [ownerId],
  );
  const medIdsQ = useLiveQuery(
    db
      .select({ id: medications.id })
      .from(medications)
      .where(and(eq(medications.ownerId, ownerId), isNull(medications.deletedAt))),
    [ownerId],
  );
  const dosesQ = useLiveQuery(
    db
      .select()
      .from(doseChanges)
      .where(and(eq(doseChanges.ownerId, ownerId), isNull(doseChanges.deletedAt))),
    [ownerId],
  );

  const doses = useMemo(() => {
    const ids = new Set(medIdsQ.data.map((m) => m.id));
    return dosesQ.data.filter((d) => ids.has(d.medicationId));
  }, [medIdsQ.data, dosesQ.data]);

  const height = profileQ.data[0]?.heightCm ?? null;
  const goal = profileQ.data[0]?.goal ?? null;
  const bmi = useMemo(
    () => (height === null ? [] : bmiPoints(weightsQ.data, height)),
    [weightsQ.data, height],
  );
  const goalBmi = height !== null && goal !== null ? bmiOf(goal, height) : null;
  const currentBmi = height === null ? null : latestBmi(weightsQ.data, height, now);

  const from = rangeStart(range, now);
  const loaded = [weightsQ, profileQ, medIdsQ, dosesQ].every(
    (q) => !q.error && q.updatedAt !== undefined,
  );
  if (!loaded) return null;

  const showSeed = isDevBuild() && isMe;
  const seed = showSeed ? (
    <Button mode="outlined" onPress={() => seedWeights(db, ownerId, Date.now())}>
      {t('charts.seed')}
    </Button>
  ) : null;

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 56, gap: 16 }}
    >
      <PersonSwitcher />
      <ChartCard title={t('charts.weightTitle')}>
        {weightsQ.data.length === 0 ? (
          <EmptyState
            icon="chart-line"
            title={t('charts.empty.title')}
            body={t('charts.empty.body')}
          />
        ) : (
          <WeightChart
            weights={weightsQ.data}
            goalKg={profileQ.data[0]?.goal ?? null}
            doseChanges={doses}
            from={from}
            now={now}
          />
        )}
        <ButtonGroup
          label={t('charts.rangeLabel')}
          selectedKey={range}
          items={RANGES.map((r) => ({
            key: r,
            label: t(`charts.range.${r}`),
            icon: 'calendar-range',
            onPress: () => setRange(r),
          }))}
        />
      </ChartCard>
      {bmi.length > 0 ? (
        <ChartCard title={t('charts.bmiTitle')}>
          {currentBmi !== null ? (
            <Text variant="displaySmall">{formatDecimal(currentBmi, 1)}</Text>
          ) : null}
          <BmiChart bmi={bmi} goalBmi={goalBmi} from={from} now={now} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('charts.bmiWhoNote')}
          </Text>
        </ChartCard>
      ) : null}
      <MeasurementsSection db={db} ownerId={ownerId} from={from} now={now} />
      <SideEffectsSection db={db} ownerId={ownerId} from={from} now={now} />
      {showComparison ? (
        <ComparisonSection db={db} ownerId={meId} viewingId={ownerId} from={from} now={now} />
      ) : null}
      {seed}
    </ScrollView>
  );
}

/** Charts tab: the viewed person's charts. Keyed on the owner so a switch remounts the live queries. */
function ChartsScreen() {
  const { db } = useSession();
  const { ownerId, isMe } = useViewingPerson();
  return db ? <ChartsContent key={ownerId} db={db} ownerId={ownerId} isMe={isMe} /> : null;
}

export default ChartsScreen;
