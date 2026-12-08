import { useMemo, useState } from 'react';
import { RefreshControl, SectionList, View } from 'react-native';
import { Button, Chip, Icon, List, Portal, Text, TouchableRipple } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { formatCm, formatDate, formatKg, formatMg, formatTime } from '../../i18n/format';
import { useVisibility } from '../../sync/status';
import { useAppTheme } from '../../theme/theme';
import { EmptyState } from '../../ui/EmptyState';
import { PersonSwitcher } from '../../ui/PersonSwitcher';
import { useViewingPerson } from '../viewing/ViewingPersonContext';
import { countSessionPhotos } from '../measurements/sessions-repo';
import { PhotoThumb } from '../photos/PhotoThumb';
import { removeOwnFiles } from '../photos/photo-repo';
import { deleteOwnItem } from './delete-item';
import { buildTimeline, type PhotoSummary, type TimelineItem, type TimelineKind } from './items';
import { useTimelineRows } from './use-timeline';
import { useScreenTop } from '../../ui/ScreenScrollView';

const KINDS: TimelineKind[] = ['weight', 'measurement', 'shot', 'checkin', 'dose_change', 'photo'];

const KIND_ICON: Record<TimelineKind, string> = {
  weight: 'scale-bathroom',
  measurement: 'tape-measure',
  shot: 'needle',
  checkin: 'emoticon-happy-outline',
  dose_change: 'arrow-up-bold-circle-outline',
  photo: 'camera-outline',
};

type TypeNames = Map<string, string>;

function dayDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

/** One-line description of an item. */
function useSummary(names: TypeNames) {
  const { t } = useTranslation();
  return (item: TimelineItem): string => {
    const s = item.summary;
    switch (item.kind) {
      case 'weight':
        return t('timeline.item.weight', { value: formatKg(s.weightKg as number) });
      case 'shot':
        return t('timeline.item.shot', {
          dose: formatMg(s.doseMg as number),
          site: t(`site.${s.site as string}`, { defaultValue: t('timeline.item.unknownSite') }),
        });
      case 'checkin':
        return t('timeline.item.checkin', { mood: s.mood as number });
      case 'photo':
        return t('timeline.item.photo', { count: (s.photos as unknown[]).length });
      case 'dose_change':
        return t('timeline.item.doseChange', { dose: formatMg(s.doseMg as number) });
      default: {
        const values = s.values as { typeId: string; valueCm: number }[];
        const list = values
          .map((v) =>
            t('timeline.item.measurementValue', {
              name: names.get(v.typeId) ?? t('timeline.item.measurementUnknown'),
              value: formatCm(v.valueCm),
            }),
          )
          .join(', ');
        return t('timeline.item.measurement', { list });
      }
    }
  };
}

type Pending = { item: TimelineItem; step: 'menu' | 'confirm'; photoCount?: number };

function TimelineContent() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { db, engine, appTooOld, account, photoFs } = useSession();
  const visibility = useVisibility();
  const { ownerId, isMe } = useViewingPerson();
  const me = account?.userId ?? '';
  const { rows, types, loaded } = useTimelineRows(db!, ownerId);
  const [filter, setFilter] = useState<ReadonlySet<TimelineKind>>(() => new Set(KINDS));
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);

  const names = useMemo<TypeNames>(
    () =>
      new Map(
        types.map((x) => [x.id, x.key !== null ? t(`measurement.${x.key}`) : (x.customName ?? '')]),
      ),
    [types, t],
  );
  const summarize = useSummary(names);
  const sections = useMemo(
    () =>
      buildTimeline(rows, filter).map((d) => ({
        title: formatDate(dayDate(d.day)),
        data: d.items,
      })),
    [rows, filter],
  );
  const hasAny = useMemo(() => buildTimeline(rows, new Set(KINDS)).length > 0, [rows]);
  const otherName = visibility.find((v) => v.ownerId === ownerId)?.displayName ?? '';

  async function onRefresh() {
    if (!engine || appTooOld) return;
    setRefreshing(true);
    try {
      await engine.syncNow();
    } finally {
      setRefreshing(false);
    }
  }

  function toggle(kind: TimelineKind) {
    setFilter((prev) => {
      const next = new Set(prev);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });
  }

  function onEdit(item: TimelineItem) {
    setPending(null);
    const params = { id: item.id };
    switch (item.kind) {
      case 'weight':
        router.push({ pathname: '/log/weight', params });
        break;
      case 'checkin':
        router.push({ pathname: '/log/checkin', params });
        break;
      case 'shot':
        router.push({ pathname: '/log/shot', params });
        break;
      case 'measurement':
        router.push({ pathname: '/log/measurements', params });
        break;
      case 'photo':
        router.push({ pathname: '/log/photo', params });
        break;
    }
  }

  function onDelete(item: TimelineItem) {
    try {
      const { removedPhotoIds } = deleteOwnItem(db!, me, item, Date.now());
      // Best effort and after the rows are gone: a file left behind is never shown again.
      if (photoFs) removeOwnFiles(photoFs, removedPhotoIds);
      setPending(null);
    } catch {
      setDeleteFailed(true);
    }
  }

  function closeDialog() {
    setPending(null);
    setDeleteFailed(false);
  }

  // A photo shown at its own time only because its session is missing here can't be edited as a group.
  const mine = (item: TimelineItem) =>
    item.ownerId === me && item.kind !== 'dose_change' && item.summary.fallback !== true;
  const muted = { color: theme.colors.onSurfaceVariant };
  const top = useScreenTop();

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingTop: top, gap: 12 }}>
        <PersonSwitcher />
        <View
          accessibilityLabel={t('timeline.filter.label')}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
        >
          {KINDS.map((k) => (
            <Chip
              key={k}
              testID={`filter-${k}`}
              selected={filter.has(k)}
              showSelectedCheck
              onPress={() => toggle(k)}
            >
              {t(`timeline.filter.${k}`)}
            </Chip>
          ))}
        </View>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.key}
        stickySectionHeadersEnabled
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
        renderSectionHeader={({ section }) => (
          <View
            style={{
              backgroundColor: theme.colors.background,
              paddingHorizontal: 24,
              paddingVertical: 8,
            }}
          >
            <Text variant="titleSmall" style={muted}>
              {section.title}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          const summary = summarize(item);
          const time = formatTime(new Date(item.at));
          const photoList = (item.summary.photos as PhotoSummary[] | undefined) ?? [];
          const row = (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 24,
                paddingVertical: 10,
              }}
            >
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
                <Icon
                  source={KIND_ICON[item.kind]}
                  size={20}
                  color={theme.colors.onPrimaryContainer}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyLarge">{summary}</Text>
                <Text variant="bodySmall" style={muted}>
                  {time}
                </Text>
                {photoList.length > 0 ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {photoList.map((p) => (
                      <PhotoThumb
                        key={p.id}
                        photo={p}
                        size={72}
                        onPress={() =>
                          router.push({
                            pathname: '/photo/[id]',
                            params: { id: p.id, revealed: '1' },
                          })
                        }
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          );
          return mine(item) ? (
            <TouchableRipple
              testID={`item-${item.key}`}
              accessibilityLabel={t('timeline.item.actions', { time, summary })}
              onLongPress={() => setPending({ item, step: 'menu' })}
              onPress={() => undefined}
            >
              {row}
            </TouchableRipple>
          ) : (
            row
          );
        }}
        ListEmptyComponent={
          loaded ? (
            hasAny ? (
              <EmptyState
                icon="filter-variant"
                title={t('timeline.emptyFiltered.title')}
                body={t('timeline.emptyFiltered.body')}
              />
            ) : isMe ? (
              <EmptyState
                icon="timeline-text-outline"
                title={t('timeline.empty.title')}
                body={t('timeline.empty.body')}
              />
            ) : (
              <EmptyState
                icon="account-outline"
                title={otherName}
                body={t('timeline.otherEmpty', { name: otherName })}
              />
            )
          ) : undefined
        }
      />
      <Portal>
        <Dialog visible={pending?.step === 'menu'} onDismiss={closeDialog}>
          <Dialog.Title>{t('timeline.menu.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{pending ? summarize(pending.item) : ''}</Text>
            {pending && pending.item.kind !== 'dose_change' ? (
              <View style={{ marginHorizontal: -24, marginTop: 8 }}>
                <List.Item
                  testID="menu-edit"
                  title={t('timeline.menu.edit')}
                  left={(p) => <List.Icon {...p} icon="pencil-outline" />}
                  onPress={() => onEdit(pending.item)}
                />
                <List.Item
                  testID="menu-delete"
                  title={t('timeline.menu.delete')}
                  left={(p) => <List.Icon {...p} icon="trash-can-outline" />}
                  onPress={() =>
                    setPending({
                      item: pending.item,
                      step: 'confirm',
                      photoCount:
                        pending.item.kind === 'measurement'
                          ? countSessionPhotos(db!, me, pending.item.id)
                          : 0,
                    })
                  }
                />
              </View>
            ) : null}
          </Dialog.Content>
        </Dialog>
        <Dialog visible={pending?.step === 'confirm'} onDismiss={closeDialog}>
          <Dialog.Title>{t('timeline.confirm.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('timeline.confirm.body')}</Text>
            {pending?.photoCount ? (
              <Text variant="bodyMedium" style={{ marginTop: 8 }}>
                {t('timeline.delete.withPhotos', { count: pending.photoCount })}
              </Text>
            ) : null}
            {deleteFailed ? (
              <Text variant="bodyMedium" style={{ color: theme.colors.error, marginTop: 8 }}>
                {t('timeline.deleteFailed')}
              </Text>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>{t('common.cancel')}</Button>
            <Button testID="confirm-delete" onPress={() => pending && onDelete(pending.item)}>
              {t('common.delete')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

/** Timeline tab: the viewed person's entries by day, with kind filters; mine can be edited or deleted. */
function TimelineScreen() {
  const { db } = useSession();
  const { ownerId } = useViewingPerson();
  // Keyed so a person switch remounts the live queries instead of showing the previous rows.
  return db ? <TimelineContent key={ownerId} /> : null;
}

export default TimelineScreen;
