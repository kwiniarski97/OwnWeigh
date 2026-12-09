import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, SectionList, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Chip,
  Portal,
  Snackbar,
  Text,
  TouchableRipple,
} from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { getKv, setKv } from '../../db/repo';
import {
  formatCm,
  formatDayHeading,
  formatDoseChange,
  formatKg,
  formatKgDelta,
  formatMg,
  formatTime,
} from '../../i18n/format';
import { useVisibility } from '../../sync/status';
import { useAppTheme } from '../../theme/theme';
import { EmptyState } from '../../ui/EmptyState';
import { PersonSwitcher } from '../../ui/PersonSwitcher';
import { useViewingPerson } from '../viewing/ViewingPersonContext';
import { countSessionPhotos } from '../measurements/sessions-repo';
import { PhotoThumb } from '../photos/PhotoThumb';
import { removeOwnFiles } from '../photos/photo-repo';
import { deleteOwnItem } from './delete-item';
import {
  buildTimeline,
  type PhotoSummary,
  type SideEffectSummary,
  type TimelineItem,
  type TimelineKind,
} from './items';
import { useTimelineRows } from './use-timeline';
import type { AppDb } from '../../db/schema';
import { SCREEN_TOP_GAP } from '../../ui/ScreenScrollView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KindTile } from '../../ui/KindTile';
import { measurementTitle } from './measurement-title';

const KINDS: TimelineKind[] = ['weight', 'measurement', 'shot', 'checkin', 'dose_change', 'photo'];

type TypeNames = Map<string, string>;

const FILTER_KEY = 'timelineFilter';
const ALL_KINDS: ReadonlySet<TimelineKind> = new Set(KINDS);

/** Kinds the user narrowed to; empty means no filter. Anything unreadable counts as none. */
function loadFilter(db: AppDb): ReadonlySet<TimelineKind> {
  try {
    const raw = JSON.parse(getKv(db, FILTER_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.filter((k): k is TimelineKind => KINDS.includes(k as TimelineKind)));
  } catch {
    return new Set();
  }
}

function dayDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

type RowText = {
  title: string;
  /** Context and time, joined; dose changes have no time (they take effect at midnight). */
  supporting: string;
  /** Extra lines under the supporting one: side effects, then the note. */
  details: string[];
  kind: string;
};

const KIND_LABEL_KEY: Record<TimelineKind, string> = {
  weight: 'weight',
  measurement: 'measurement',
  shot: 'shot',
  checkin: 'checkin',
  dose_change: 'doseChange',
  photo: 'photo',
};

const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');

/** Value-first text of an item: the value as title, then what it relates to and when. */
function useRowText(names: TypeNames, medNames: Map<string, string>, showMedication: boolean) {
  const { t } = useTranslation();
  return (item: TimelineItem): RowText => {
    const s = item.summary;
    const time = formatTime(new Date(item.at));
    const kind = t(`today.latest.kind.${KIND_LABEL_KEY[item.kind]}`);
    const note = typeof s.note === 'string' && s.note.trim() !== '' ? s.note.trim() : null;
    const med = showMedication ? medNames.get(s.medicationId as string) : undefined;
    const details: string[] = [];
    let title: string;
    let supporting: string;
    switch (item.kind) {
      case 'weight': {
        const delta = s.deltaKg as number | null;
        title = formatKg(s.weightKg as number);
        supporting = join([
          delta === null
            ? null
            : delta === 0
              ? t('timeline.item.weightSame')
              : formatKgDelta(delta),
          time,
        ]);
        break;
      }
      case 'shot':
        title = formatMg(s.doseMg as number);
        supporting = join([
          med,
          t(`site.${s.site as string}`, { defaultValue: t('timeline.item.unknownSite') }),
          time,
        ]);
        break;
      case 'checkin': {
        const mood = s.mood as number;
        title = t('timeline.item.checkin', { label: t(`log.checkin.moods.${mood}`), mood });
        supporting = time;
        const effects = (s.sideEffects as SideEffectSummary[])
          .map((e) =>
            e.tag === 'custom' && e.customName ? e.customName : t(`sideEffect.${e.tag}`),
          )
          .join(', ');
        if (effects) details.push(effects);
        break;
      }
      case 'photo':
        title = t('timeline.item.photo', { count: (s.photos as unknown[]).length });
        supporting = time;
        break;
      case 'dose_change':
        title = formatDoseChange(s.previousDoseMg as number | null, s.doseMg as number);
        supporting = join([t('timeline.item.doseChangeNew'), med]);
        break;
      default: {
        const values = s.values as { typeId: string; valueCm: number }[];
        title = measurementTitle(values, (typeId, valueCm) =>
          t('timeline.item.measurementValue', {
            name: names.get(typeId) ?? t('timeline.item.measurementUnknown'),
            value: formatCm(valueCm),
          }),
        );
        supporting = time;
      }
    }
    if (note) details.push(note);
    return { title, supporting, details, kind };
  };
}

type Pending = { item: TimelineItem; photoCount: number };
type Snack = { id: number; message: string; action?: { label: string; onPress: () => void } };

/** How long "Usunięto" offers Cofnij; the rows are only deleted once it has passed. */
const UNDO_MS = 6000;

function TimelineContent({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { db, engine, appTooOld, account, photoFs } = useSession();
  const visibility = useVisibility();
  const { ownerId, isMe } = useViewingPerson();
  const me = account?.userId ?? '';
  const { rows, types, medications, loaded, error } = useTimelineRows(db!, ownerId);
  const [filter, setFilter] = useState<ReadonlySet<TimelineKind>>(() => loadFilter(db!));
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [snack, setSnack] = useState<Snack | null>(null);
  // A confirmed delete is hidden at once but only written when the undo window closes, so Cofnij can
  // bring it back whole (a tombstone that already synced can't be revived on the server).
  const [hiddenKey, setHiddenKey] = useState<string | null>(null);
  const queued = useRef<TimelineItem | null>(null);

  const names = useMemo<TypeNames>(
    () =>
      new Map(
        types.map((x) => [x.id, x.key !== null ? t(`measurement.${x.key}`) : (x.customName ?? '')]),
      ),
    [types, t],
  );
  const medNames = useMemo(() => new Map(medications.map((x) => [x.id, x.name])), [medications]);
  // The medication name only helps when there is more than one to tell apart.
  const showMedication = useMemo(
    () =>
      new Set(
        [...rows.shots, ...rows.doseChanges]
          .filter((x) => x.deletedAt === null)
          .map((x) => x.medicationId),
      ).size > 1,
    [rows],
  );
  const rowText = useRowText(names, medNames, showMedication);
  const sections = useMemo(() => {
    const now = Date.now();
    return buildTimeline(rows, filter.size === 0 ? ALL_KINDS : filter)
      .map((d) => ({
        title: formatDayHeading(dayDate(d.day), now),
        data: d.items.filter((i) => i.key !== hiddenKey),
      }))
      .filter((d) => d.data.length > 0);
  }, [rows, filter, hiddenKey]);
  const hasAny = useMemo(
    () => buildTimeline(rows, ALL_KINDS).some((d) => d.items.some((i) => i.key !== hiddenKey)),
    [rows, hiddenKey],
  );
  const otherName = visibility.find((v) => v.ownerId === ownerId)?.displayName ?? '';

  async function onRefresh() {
    if (!engine) return;
    // A new snackbar would replace "Usunięto · Cofnij" without dismissing it, leaving the delete queued
    // (and the row hidden) indefinitely; end the undo window now instead.
    if (queued.current) {
      setSnack(null); // its Cofnij would no longer do anything
      commitDelete();
    }
    if (appTooOld) {
      setSnack({ id: Date.now(), message: t('sync.appTooOld') });
      return;
    }
    setRefreshing(true);
    try {
      const outcome = await engine.syncNow();
      if (!outcome.ok)
        setSnack({
          id: Date.now(),
          message: t('timeline.syncFailed'),
          action: { label: t('timeline.retry'), onPress: () => void onRefresh() },
        });
    } catch {
      setSnack({
        id: Date.now(),
        message: t('timeline.syncFailed'),
        action: { label: t('timeline.retry'), onPress: () => void onRefresh() },
      });
    } finally {
      setRefreshing(false);
    }
  }

  function toggle(kind: TimelineKind) {
    setFilter((prev) => {
      const next = new Set(prev);
      if (!next.delete(kind)) next.add(kind);
      saveFilter(next);
      return next;
    });
  }

  function saveFilter(next: ReadonlySet<TimelineKind>) {
    try {
      setKv(db!, FILTER_KEY, JSON.stringify([...next]));
    } catch {
      // Not remembering the filter is harmless.
    }
  }

  function clearFilter() {
    const none: ReadonlySet<TimelineKind> = new Set();
    setFilter(none);
    saveFilter(none);
  }

  function onEdit(item: TimelineItem) {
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
    commitDelete(); // a delete still waiting for its undo window is final now
    queued.current = item;
    setHiddenKey(item.key);
    setPending(null);
    setSnack({
      id: Date.now(),
      message: t('timeline.deleted'),
      action: { label: t('timeline.undo'), onPress: undoDelete },
    });
  }

  function undoDelete() {
    queued.current = null;
    setHiddenKey(null);
  }

  /** Writes the queued delete. Best effort on files, after the rows are gone: a file left behind is never shown again. */
  function commitDelete() {
    const item = queued.current;
    if (item === null) return;
    queued.current = null;
    try {
      const { removedPhotoIds } = deleteOwnItem(db!, me, item, Date.now());
      if (photoFs) removeOwnFiles(photoFs, removedPhotoIds);
    } catch {
      setHiddenKey(null);
      setSnack({ id: Date.now(), message: t('timeline.deleteFailed') });
    }
  }

  // Leaving the screen (or switching person) ends the undo window.
  const commitRef = useRef(commitDelete);
  commitRef.current = commitDelete;
  useEffect(() => () => commitRef.current(), []);

  function askDelete(item: TimelineItem) {
    setPending({
      item,
      photoCount: item.kind === 'measurement' ? countSessionPhotos(db!, me, item.id) : 0,
    });
  }

  function closeDialog() {
    setPending(null);
  }

  // A photo shown at its own time only because its session is missing here can't be edited as a group.
  const mine = (item: TimelineItem) =>
    item.ownerId === me && item.kind !== 'dose_change' && item.summary.fallback !== true;
  const muted = { color: theme.colors.onSurfaceVariant };
  const insets = useSafeAreaInsets();

  return (
    // The list starts below the status bar: its sticky date headers stick to the list's top edge,
    // which would otherwise sit under the clock.
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: theme.colors.background }}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.key}
        stickySectionHeadersEnabled
        ListHeaderComponent={
          <View style={{ paddingTop: SCREEN_TOP_GAP, paddingBottom: 8, gap: 12 }}>
            <View style={{ paddingHorizontal: 24, gap: 12 }}>
              <PersonSwitcher />
              {!isMe ? (
                <Text variant="bodySmall" style={muted} testID="timeline-readonly">
                  {t('timeline.readOnly')}
                </Text>
              ) : null}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityLabel={t('timeline.filter.label')}
              contentContainerStyle={{ paddingHorizontal: 24, gap: 8 }}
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
            </ScrollView>
          </View>
        }
        refreshControl={
          // Without a sync engine (not signed in) there is nothing to pull.
          engine ? (
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          ) : undefined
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
          const { title, supporting, details, kind } = rowText(item);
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
              <KindTile kind={item.kind} />
              <View style={{ flex: 1 }}>
                <Text variant="titleMedium" style={{ fontVariant: ['tabular-nums'] }}>
                  {title}
                </Text>
                {supporting ? (
                  <Text variant="bodySmall" style={muted}>
                    {supporting}
                  </Text>
                ) : null}
                {details.map((line) => (
                  <Text key={line} variant="bodySmall" style={muted} numberOfLines={2}>
                    {line}
                  </Text>
                ))}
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
              accessibilityLabel={t('timeline.item.a11y', {
                kind,
                title,
                supporting: join([supporting, ...details]),
              })}
              accessibilityHint={t('timeline.item.hint')}
              accessibilityActions={[
                { name: 'activate' },
                { name: 'delete', label: t('timeline.item.deleteAction') },
              ]}
              onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'delete') askDelete(item);
                else if (e.nativeEvent.actionName === 'activate') onEdit(item);
              }}
              onLongPress={() => askDelete(item)}
              onPress={() => onEdit(item)}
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
                actionLabel={t('timeline.emptyFiltered.action')}
                onAction={clearFilter}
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
          ) : error ? (
            <EmptyState
              icon="alert-circle-outline"
              title={t('timeline.loadError.title')}
              body={t('timeline.loadError.body')}
              actionLabel={t('timeline.loadError.action')}
              onAction={onRetry}
            />
          ) : (
            <View style={{ padding: 48, alignItems: 'center' }}>
              <ActivityIndicator accessibilityLabel={t('common.loading')} />
            </View>
          )
        }
      />
      <Snackbar
        key={snack?.id}
        visible={snack !== null}
        duration={UNDO_MS}
        onDismiss={() => {
          // Cleared first: a failed commit shows its own message, which must not be wiped here.
          setSnack(null);
          commitDelete();
        }}
        // In the scene, not a Portal, so it sits above the tab bar; no inset padding needed there.
        wrapperStyle={{ paddingBottom: 0 }}
        action={snack?.action}
      >
        {snack?.message ?? ''}
      </Snackbar>
      <Portal>
        <Dialog visible={pending !== null} onDismiss={closeDialog}>
          <Dialog.Title>{t('timeline.confirm.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('timeline.confirm.body')}</Text>
            {pending?.photoCount ? (
              <Text variant="bodyMedium" style={{ marginTop: 8 }}>
                {t('timeline.delete.withPhotos', { count: pending.photoCount })}
              </Text>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>{t('common.cancel')}</Button>
            <Button
              testID="confirm-delete"
              textColor={theme.colors.error}
              onPress={() => pending && onDelete(pending.item)}
            >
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
  const [attempt, setAttempt] = useState(0);
  return db ? (
    <TimelineContent key={`${ownerId}:${attempt}`} onRetry={() => setAttempt((n) => n + 1)} />
  ) : null;
}

export default TimelineScreen;
