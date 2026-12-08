import { useEffect, useRef, useState } from 'react';
import { RefreshControl, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, Icon, Text, TouchableRipple } from 'react-native-paper';
import { useRouter } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import {
  formatDaysAgo,
  formatEntryAge,
  formatKg,
  formatMg,
  formatWeekdayDate,
  formatWeekdayTime,
} from '../../i18n/format';
import { useVisibility } from '../../sync/status';
import { useEntering, useLayoutTransition } from '../../theme/entering';
import { useAppTheme } from '../../theme/theme';
import { ButtonGroup } from '../../ui/ButtonGroup';
import { CookieBadge } from '../../ui/CookieBadge';
import { EmptyState } from '../../ui/EmptyState';
import { KindTile } from '../../ui/KindTile';
import { PersonSwitcher } from '../../ui/PersonSwitcher';
import { RejectedChangesNotice } from '../../ui/RejectedChangesNotice';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { SyncStatusChip } from '../../ui/SyncStatusChip';
import { WavyProgress } from '../../ui/WavyProgress';
import type { TimelineItem } from '../timeline/items';
import { useViewingPerson } from '../viewing/ViewingPersonContext';
import { MilestoneReaction } from './MilestoneReaction';
import { shotSatisfied, type ShotSlotKey } from './shot-transition';
import { shotCountdown, shotDueByToday } from './today-model';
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

const EDIT_ROUTES = {
  weight: '/log/weight',
  checkin: '/log/checkin',
  shot: '/log/shot',
  measurement: '/log/measurements',
  photo: '/log/photo',
} as const;

/** Entry kinds that have an edit sheet, and only for entries I own (same rule as the timeline). */
function editRouteFor(item: TimelineItem, canEdit: boolean) {
  if (!canEdit || item.summary.fallback === true) return null;
  return item.kind === 'dose_change' ? null : EDIT_ROUTES[item.kind];
}

/** One recent entry; opens its edit sheet when it is mine to edit, otherwise the timeline. */
function LatestRow({ item, now, canEdit }: { item: TimelineItem; now: number; canEdit: boolean }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const s = item.summary;
  let title: string;
  let kind: string;
  switch (item.kind) {
    case 'weight':
      title = formatKg(s.weightKg as number);
      kind = t('today.latest.kind.weight');
      break;
    case 'shot':
      title = t('today.latest.shot', {
        dose: formatMg(s.doseMg as number),
        site: t(`site.${s.site as string}`, { defaultValue: t('today.latest.unknownSite') }),
      });
      kind = t('today.latest.kind.shot');
      break;
    case 'checkin':
      title = t('today.latest.checkin', { mood: s.mood as number });
      kind = t('today.latest.kind.checkin');
      break;
    case 'dose_change':
      title = formatMg(s.doseMg as number);
      kind = t('today.latest.kind.doseChange');
      break;
    case 'photo':
      title = t('today.latest.photo', { count: (s.photos as unknown[]).length });
      kind = t('today.latest.kind.photo');
      break;
    default:
      title = t('today.latest.measurement', { count: (s.values as unknown[]).length });
      kind = t('today.latest.kind.measurement');
  }
  const supporting = `${kind} · ${formatEntryAge(item.at, now)}`;
  const editRoute = editRouteFor(item, canEdit);
  const open = () => {
    if (editRoute) router.push({ pathname: editRoute, params: { id: item.id } });
    else router.navigate('/timeline');
  };
  return (
    <TouchableRipple
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={t('today.latest.rowA11y', { title, supporting })}
      accessibilityHint={editRoute ? t('today.latest.editHint') : t('today.latest.timelineHint')}
      borderless
      style={{ borderRadius: 16 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <KindTile kind={item.kind} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyLarge">{title}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {supporting}
          </Text>
        </View>
      </View>
    </TouchableRipple>
  );
}

/** "−0,8 kg w ciągu 7 dni", or "bez zmian od 7 dni" when the change rounds to nothing. */
function trendText(t: TFunction, trend: { deltaKg: number; days: number }): string {
  if (trend.deltaKg === 0) return t('today.weight.trendFlat', { count: trend.days });
  const sign = trend.deltaKg < 0 ? '\u2212' : '+';
  return t('today.weight.trend', {
    kg: `${sign}${formatKg(Math.abs(trend.deltaKg))}`,
    count: trend.days,
  });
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
  const { db, engine, appTooOld, account } = useSession();
  const visibility = useVisibility();
  const { ownerId, isMe } = useViewingPerson();
  const now = useNow();
  const [refreshing, setRefreshing] = useState(false);
  const { model, loaded } = useToday(db!, ownerId, now);
  const { weight, shot, latest } = model;
  const entering = useEntering();
  const layout = useLayoutTransition();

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
  const logShot = (medicationId: string) =>
    router.push({ pathname: LOG_ROUTES.shot, params: { medicationId } });
  const percent = weight ? Math.round(weight.progress0to1 * 100) : 0;
  let changeText: string | null = null;
  if (weight) {
    const lost = weight.lostKg;
    if (Math.abs(lost) < 0.05)
      changeText = t(weight.onlyReading ? 'today.weight.firstReading' : 'today.weight.noChange');
    else if (lost > 0 && weight.startKg > weight.goalKg)
      changeText = t('today.weight.lost', { kg: formatKg(lost), percent });
    else
      changeText = t('today.weight.changed', {
        kg: `${lost < 0 ? '+' : '\u2212'}${formatKg(Math.abs(lost))}`,
      });
  }
  const otherName = visibility.find((v) => v.ownerId === ownerId)?.displayName ?? '';
  const muted = { color: theme.colors.onSurfaceVariant };
  // Text on the shot card's tertiaryContainer surface.
  const onCard = { color: theme.colors.onTertiaryContainer };
  const shotDue = shot ? shotDueByToday(shot.status, now) : false;
  const doseText = shot
    ? shot.doseMg === null
      ? t('today.shot.doseUnknown')
      : formatMg(shot.doseMg)
    : '';

  return (
    <ScreenScrollView
      contentContainerStyle={{ padding: 24, paddingBottom: 40, gap: 32 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
    >
      <View style={{ gap: 12 }}>
        <Text variant="labelLarge" style={muted}>
          {formatWeekdayDate(now)}
        </Text>
        <PersonSwitcher />
      </View>
      {isMe ? <RejectedChangesNotice /> : null}
      {isMe ? <MilestoneHost now={now.getTime()} /> : null}
      {weight ? (
        <Animated.View entering={entering} layout={layout} style={{ gap: 8 }}>
          <Text variant="labelLarge" style={muted}>
            {t('today.weight.label')}
          </Text>
          <Text variant="displayMedium">{formatKg(weight.currentKg)}</Text>
          <Text variant="labelMedium" style={muted}>
            {[
              t('today.weight.measured', {
                when: formatDaysAgo(weight.measuredAt, now.getTime()),
              }),
              weight.trend ? trendText(t, weight.trend) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <WavyProgress
            width={width - 48}
            progress={weight.progress0to1}
            accessibilityLabel={t('today.weight.progressA11y', { percent })}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="labelMedium" style={muted}>
              {t('today.weight.start', { kg: formatKg(weight.startKg) })}
            </Text>
            <Text variant="labelMedium" style={muted}>
              {t('today.weight.goal', { kg: formatKg(weight.goalKg) })}
            </Text>
          </View>
          {changeText ? (
            <Text variant="bodyMedium" style={muted}>
              {changeText}
            </Text>
          ) : null}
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
          layout={layout}
          style={{ borderRadius: 28, backgroundColor: theme.colors.tertiaryContainer }}
        >
          {/* The whole card logs a shot (mine only): the quick row has no shot button, so this is
              the way to log one early or late, not just on the due day. */}
          <TouchableRipple
            disabled={!isMe}
            onPress={() => logShot(shot.medicationId)}
            accessibilityRole={isMe ? 'button' : undefined}
            accessibilityHint={isMe ? t('today.shot.cardHint') : undefined}
            borderless
            style={{ borderRadius: 28 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16 }}>
              {shot.status.state === 'overdue' ? (
                <CookieBadge state="overdue" celebrateKey={celebrateKey} />
              ) : (
                <CookieBadge
                  state="upcoming"
                  celebrateKey={celebrateKey}
                  {...shotCountdown(shot.status.slot, now)}
                />
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="labelLarge" style={onCard}>
                  {shot.status.state === 'overdue'
                    ? t('today.shot.overdueTitle')
                    : t('today.shot.next')}
                </Text>
                <Text variant="titleMedium" style={onCard}>
                  {formatWeekdayTime(shot.status.slot)}
                </Text>
                <Text variant="bodyMedium" style={onCard}>
                  {isMe
                    ? t('today.shot.doseSite', { dose: doseText, site: t(`site.${shot.site}`) })
                    : doseText}
                </Text>
                {isMe && shotDue ? (
                  <Button
                    mode="contained"
                    buttonColor={theme.colors.tertiary}
                    textColor={theme.colors.onTertiary}
                    compact
                    onPress={() => logShot(shot.medicationId)}
                    accessibilityHint={
                      shot.status.state === 'overdue' ? t('today.shot.overdueHint') : undefined
                    }
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={{ alignSelf: 'flex-start', marginTop: 10 }}
                  >
                    {t('today.shot.log')}
                  </Button>
                ) : null}
              </View>
              {isMe && !shotDue ? (
                <Icon source="chevron-right" size={24} color={theme.colors.onTertiaryContainer} />
              ) : null}
            </View>
          </TouchableRipple>
        </Animated.View>
      ) : null}
      {isMe ? (
        <Animated.View entering={entering} layout={layout}>
          <ButtonGroup
            wrap
            label={t('today.quick.label')}
            items={[
              { key: 'weight', label: t('today.quick.weight'), icon: 'scale-bathroom' },
              { key: 'checkin', label: t('today.quick.checkin'), icon: 'emoticon-happy-outline' },
              { key: 'measurements', label: t('today.quick.measurements'), icon: 'tape-measure' },
              { key: 'photo', label: t('today.quick.photo'), icon: 'camera-outline' },
            ].map((q) => ({ ...q, onPress: () => log(q.key as keyof typeof LOG_ROUTES) }))}
          />
        </Animated.View>
      ) : null}
      {latest.length > 0 ? (
        <Animated.View entering={entering} layout={layout} style={{ gap: 4 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 4,
            }}
          >
            <Text variant="titleMedium">{t('today.latest.title')}</Text>
            <Button
              mode="text"
              compact
              onPress={() => router.navigate('/timeline')}
              hitSlop={{ top: 8, bottom: 8 }}
              style={{ marginRight: -12 }}
            >
              {t('today.latest.seeAll')}
            </Button>
          </View>
          {latest.map((item) => (
            <LatestRow
              key={item.key}
              item={item}
              now={now.getTime()}
              canEdit={isMe && item.ownerId === account?.userId}
            />
          ))}
        </Animated.View>
      ) : null}
      <View style={{ alignItems: 'flex-start' }}>
        <SyncStatusChip />
      </View>
    </ScreenScrollView>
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
