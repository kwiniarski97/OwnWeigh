import { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { Chip, Icon, Text } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { formatKg, formatMg, formatTimeAgo, formatWeekdayTime } from '../../i18n/format';
import { useVisibility } from '../../sync/status';
import { useEntering } from '../../theme/entering';
import { useAppTheme } from '../../theme/theme';
import { ButtonGroup } from '../../ui/ButtonGroup';
import { CookieBadge } from '../../ui/CookieBadge';
import { EmptyState } from '../../ui/EmptyState';
import { PersonSwitcher } from '../../ui/PersonSwitcher';
import { SyncStatusChip } from '../../ui/SyncStatusChip';
import { WavyProgress } from '../../ui/WavyProgress';
import type { TimelineItem } from '../timeline/items';
import { useViewingPerson } from '../viewing/ViewingPersonContext';
import { MilestoneReaction } from './MilestoneReaction';
import { shotSatisfied, type ShotSlotKey } from './shot-transition';
import { shotCountdown } from './today-model';
import { useMilestone } from './use-milestone';
import { useNow } from './use-now';
import { useToday } from './use-today';

const LOG_ROUTES = {
  weight: '/log/weight',
  shot: '/log/shot',
  checkin: '/log/checkin',
  measurements: '/log/measurements',
  photo: '/log/photo',
} as const;

const KIND_ICON: Record<TimelineItem['kind'], string> = {
  weight: 'scale-bathroom',
  measurement: 'tape-measure',
  shot: 'needle',
  checkin: 'emoticon-happy-outline',
  dose_change: 'arrow-up-bold-circle-outline',
  photo: 'camera-outline',
};

function LatestRow({ item, now }: { item: TimelineItem; now: number }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const s = item.summary;
  let text: string;
  switch (item.kind) {
    case 'weight':
      text = t('today.latest.weight', { value: formatKg(s.weightKg as number) });
      break;
    case 'shot':
      text = t('today.latest.shot', {
        dose: formatMg(s.doseMg as number),
        site: t(`site.${s.site as string}`, { defaultValue: t('today.latest.unknownSite') }),
      });
      break;
    case 'checkin':
      text = t('today.latest.checkin', { mood: s.mood as number });
      break;
    case 'dose_change':
      text = t('today.latest.doseChange', { dose: formatMg(s.doseMg as number) });
      break;
    case 'photo':
      text = t('today.latest.photo', { count: (s.photos as unknown[]).length });
      break;
    default:
      text = t('today.latest.measurement');
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.primaryContainer,
        }}
      >
        <Icon source={KIND_ICON[item.kind]} size={20} color={theme.colors.onPrimaryContainer} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyLarge">{text}</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {formatTimeAgo(item.at, now)}
        </Text>
      </View>
    </View>
  );
}

/** Reacts to milestones of my own data; mounted only while I am the person viewed. */
function MilestoneHost({ now }: { now: number }) {
  const { db, account } = useSession();
  const [milestone, dismiss] = useMilestone(db!, account!.userId, now);
  return milestone ? (
    <MilestoneReaction key={milestone.id} milestone={milestone} onDone={dismiss} />
  ) : null;
}

function TodayContent() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { db, engine, appTooOld } = useSession();
  const visibility = useVisibility();
  const { ownerId, isMe } = useViewingPerson();
  const now = useNow();
  const [refreshing, setRefreshing] = useState(false);
  const { model, loaded } = useToday(db!, ownerId, now);
  const { weight, shot, latest } = model;
  const entering = useEntering();

  // Plays the badge's check when the slot it was counting toward gets satisfied while mounted.
  const [celebrateKey, setCelebrateKey] = useState(0);
  const prevSlot = useRef<ShotSlotKey | null>(null);
  const slotMs = shot ? shot.status.slot.getTime() : null;
  const medId = shot?.medicationId ?? null;
  const lastShotId = shot?.lastShotId ?? null;
  useEffect(() => {
    const next =
      slotMs !== null && medId !== null
        ? { ownerId, medicationId: medId, slotMs, lastShotId }
        : null;
    if (shotSatisfied(prevSlot.current, next)) setCelebrateKey((k) => k + 1);
    prevSlot.current = next;
  }, [ownerId, medId, slotMs, lastShotId]);

  async function onRefresh() {
    if (!engine || appTooOld) return;
    setRefreshing(true);
    try {
      await engine.syncNow();
    } finally {
      setRefreshing(false);
    }
  }

  const log = (key: keyof typeof LOG_ROUTES) => router.push(LOG_ROUTES[key]);
  const percent = weight ? Math.round(weight.progress0to1 * 100) : 0;
  const otherName = visibility.find((v) => v.ownerId === ownerId)?.displayName ?? '';
  const muted = { color: theme.colors.onSurfaceVariant };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 56, gap: 20 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
    >
      <PersonSwitcher />
      {isMe ? <MilestoneHost now={now.getTime()} /> : null}
      {weight ? (
        <Animated.View entering={entering} style={{ gap: 6 }}>
          <Text variant="labelLarge" style={muted}>
            {t('today.weight.label')}
          </Text>
          <Text variant="displayMedium">{formatKg(weight.currentKg)}</Text>
          <WavyProgress
            width={width - 48}
            progress={weight.progress0to1}
            accessibilityLabel={t('today.weight.progressA11y', { percent })}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="labelMedium" style={muted}>
              {formatKg(weight.startKg)}
            </Text>
            <Text variant="labelMedium" style={muted}>
              {t('today.weight.goal', { kg: formatKg(weight.goalKg) })}
            </Text>
          </View>
          <Text variant="bodyMedium" style={muted}>
            {weight.lostKg > 0
              ? t('today.weight.lost', { kg: formatKg(weight.lostKg), percent })
              : t('today.weight.changed', {
                  kg: `${weight.lostKg < 0 ? '+' : ''}${formatKg(Math.abs(weight.lostKg))}`,
                })}
          </Text>
        </Animated.View>
      ) : null}
      {loaded && !weight ? (
        isMe ? (
          <EmptyState
            icon="scale-bathroom"
            title={t('today.empty.title')}
            body={t('today.empty.body')}
            actionLabel={t('today.empty.cta')}
            onAction={() => log('weight')}
          />
        ) : (
          <EmptyState
            icon="account-outline"
            title={otherName}
            body={t('today.empty.other', { name: otherName })}
          />
        )
      ) : null}
      {shot ? (
        <Animated.View
          entering={entering}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 16,
            padding: 16,
            borderRadius: 28,
            backgroundColor: theme.colors.surfaceVariant,
          }}
        >
          {shot.status.state === 'overdue' ? (
            <CookieBadge state="overdue" celebrateKey={celebrateKey} />
          ) : (
            <CookieBadge
              state="upcoming"
              celebrateKey={celebrateKey}
              {...shotCountdown(shot.status.slot, now)}
            />
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="labelLarge" style={muted}>
              {shot.status.state === 'overdue'
                ? t('today.shot.overdueTitle')
                : t('today.shot.next')}
            </Text>
            <Text variant="titleMedium">{formatWeekdayTime(shot.status.slot)}</Text>
            {shot.status.state === 'overdue' && isMe ? (
              <Text variant="bodySmall" style={muted}>
                {t('today.shot.overdueHint')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row' }}>
              <Chip compact>
                {shot.doseMg === null ? t('today.shot.doseUnknown') : formatMg(shot.doseMg)}
              </Chip>
            </View>
            {isMe ? (
              <Text variant="bodySmall" style={muted}>
                {t('today.shot.nextSite', { site: t(`site.${shot.site}`) })}
              </Text>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
      {isMe ? (
        <ButtonGroup
          label={t('today.quick.label')}
          items={[
            { key: 'weight', label: t('today.quick.weight'), icon: 'scale-bathroom' },
            { key: 'shot', label: t('today.quick.shot'), icon: 'needle' },
            { key: 'checkin', label: t('today.quick.checkin'), icon: 'emoticon-happy-outline' },
            { key: 'measurements', label: t('today.quick.measurements'), icon: 'tape-measure' },
            { key: 'photo', label: t('today.quick.photo'), icon: 'camera-outline' },
          ].map((q) => ({ ...q, onPress: () => log(q.key as keyof typeof LOG_ROUTES) }))}
        />
      ) : null}
      {latest.length > 0 ? (
        <Animated.View entering={entering} style={{ gap: 12 }}>
          <Text variant="titleMedium">{t('today.latest.title')}</Text>
          {latest.map((item) => (
            <LatestRow key={item.key} item={item} now={now.getTime()} />
          ))}
        </Animated.View>
      ) : null}
      <View style={{ alignItems: 'flex-start' }}>
        <SyncStatusChip />
      </View>
    </ScrollView>
  );
}

/** Today tab: the viewed person's weight, next shot, quick-log buttons and latest entries. */
function TodayScreen() {
  const { db } = useSession();
  const { ownerId } = useViewingPerson();
  // Keyed so a person switch remounts the live queries instead of showing the previous rows.
  return db ? <TodayContent key={ownerId} /> : null;
}

export default TodayScreen;
