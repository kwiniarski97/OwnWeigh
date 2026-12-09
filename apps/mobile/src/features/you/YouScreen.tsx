import { View } from 'react-native';
import { List, Switch, Text } from 'react-native-paper';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { currentDose } from '@ow/shared';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { SUPPORTED_LANGUAGES } from '../../i18n';
import { formatKg, formatMg } from '../../i18n/format';
import { useLock } from '../../lock/LockProvider';
import { useSyncStatus } from '../../sync/status';
import { useRejectedNotice } from '../../sync/rejected-notice';
import { RejectedChangesNotice } from '../../ui/RejectedChangesNotice';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { SCREEN_INSET, SectionHeader } from '../../ui/SectionHeader';
import { syncLabel } from '../../ui/sync-label';
import { useNow } from '../today/use-now';
import { useActiveMeasurementTypes } from '../measurements/use-measurement-types';
import { useDoseChanges, useMedications } from '../medication/use-medication';
import { useBlurSetting } from '../photos/blur-setting';
import { useProfile } from '../profile/use-profile';
import { useEnabledReminderRules, useOutgoingShareCount } from './use-you-summary';

/** One line of live state under a row's title; undefined while unknown (the row stays title-only). */
type Hints = Partial<
  Record<
    'profile' | 'medications' | 'measurementTypes' | 'reminders' | 'sharing' | 'security',
    string
  >
>;

type Row = {
  key: string;
  label: string;
  icon: string;
  /** Where the row goes; absent on a toggle row, which only flips its switch. */
  href?: Href;
  hint?: string;
  /** A trailing control that replaces the chevron; the row itself toggles it. */
  toggle?: { value: boolean; onChange: (v: boolean) => void; testID: string; label: string };
};

/** Rows that show live data from the local database; mounted only with a signed-in session. */
function useLiveHints(db: AppDb, me: string, now: Date): Hints {
  const { t } = useTranslation();
  const { profile } = useProfile(db, me);
  const { medications } = useMedications(db, me);
  const active = medications.find((m) => m.active) ?? null;
  const { doseChanges } = useDoseChanges(db, active?.id ?? '');
  const { types } = useActiveMeasurementTypes(db, me);
  const rules = useEnabledReminderRules(db, me);
  const shares = useOutgoingShareCount();

  const hints: Hints = {};
  if (profile) hints.profile = t('you.list.profileGoal', { goal: formatKg(profile.goalWeightKg) });
  if (active) {
    const dose = currentDose(doseChanges, now.getTime());
    const base =
      dose === null
        ? active.name
        : t('you.list.medicationLine', { name: active.name, dose: formatMg(dose) });
    const more = medications.filter((m) => m.active).length - 1;
    hints.medications =
      more > 0 ? t('you.list.medicationMore', { summary: base, count: more }) : base;
  } else {
    // Medications that are all switched off are paused, not missing.
    hints.medications =
      medications.length > 0 ? t('you.list.medicationPaused') : t('you.list.medicationNone');
  }
  hints.measurementTypes = t('you.list.typesActive', { count: types.length });
  hints.reminders = rules.length
    ? rules
        .map((r) => {
          const time = r.schedule.time;
          const when =
            r.schedule.type === 'weekly'
              ? t('you.list.reminderWeekly', {
                  day: t(`schedule.weekdayShort.${r.schedule.weekday}`),
                  time,
                })
              : t('you.list.reminderEvery', { count: r.schedule.n, time });
          const what = t(
            r.kind === 'weigh_in' ? 'you.list.reminderWeigh' : 'you.list.reminderMeasure',
          );
          return t('you.list.reminderLine', { what, when });
        })
        .join(' · ')
    : t('you.list.remindersOff');
  if (shares !== null)
    hints.sharing =
      shares === 0 ? t('you.list.sharingNone') : t('you.list.sharingCount', { count: shares });
  return hints;
}

/** Rows whose subtitle changes by itself (sync age, a late server read); the snapshot runner masks them. */
const ROW_TEST_IDS: Record<string, string> = {
  account: 'you-account-row',
  sharing: 'you-sharing-row',
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The "Ty" tab: a list of places, in three groups, each row showing its current state. */
export function YouScreen() {
  const { account, db } = useSession();
  if (account && db) return <Connected db={db} me={account.userId} />;
  return <Screen hints={{}} accountHint={undefined} />;
}

function Connected({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const { account, appTooOld } = useSession();
  const status = useSyncStatus();
  const now = useNow();
  const hints = useLiveHints(db, me, now);
  const host = account ? hostOf(account.serverUrl) : '';
  const accountHint = t('you.list.accountLine', {
    status: syncLabel(t, status, appTooOld, now.getTime()).label,
    host,
  });
  return <Screen hints={hints} accountHint={accountHint} />;
}

function Screen({ hints, accountHint }: { hints: Hints; accountHint: string | undefined }) {
  const { t } = useTranslation();
  const router = useRouter();
  const lock = useLock();
  const [blur, setBlur] = useBlurSetting();
  const rejected = useRejectedNotice();
  const lockOn = lock.status === 'unlocked';
  const hasSecondLanguage = (SUPPORTED_LANGUAGES as readonly string[]).length > 1;

  const row = (
    key: string,
    icon: string,
    href: Href | undefined,
    hint?: string,
    label: string = t(`you.list.${key}`),
  ): Row => ({ key, label, icon, href, hint });
  const groups: { key: string; title: string; rows: Row[] }[] = [
    {
      key: 'care',
      title: t('you.list.groupCare'),
      rows: [
        row(
          'profile',
          'account-outline',
          '/you/profile',
          hints.profile ?? t('you.list.profileHint'),
        ),
        row('medications', 'needle', '/you/medications', hints.medications),
        row('measurementTypes', 'ruler', '/you/measurement-types', hints.measurementTypes),
        row(
          'reminders',
          'bell-outline',
          '/you/reminders',
          hints.reminders,
          t('you.reminders.link'),
        ),
      ],
    },
    {
      key: 'privacy',
      title: t('you.list.groupPrivacy'),
      rows: [
        row('sharing', 'account-multiple-outline', '/you/sharing', hints.sharing),
        {
          ...row(
            'photos',
            'image-outline',
            undefined,
            blur ? t('you.list.photosBlurOn') : t('you.list.photosBlurOff'),
          ),
          toggle: {
            value: blur,
            onChange: setBlur,
            testID: 'photos-blur',
            label: t('photos.settings.blur'),
          },
        },
        row(
          'security',
          'lock-outline',
          '/you/security',
          lockOn ? t('you.list.lockOn') : t('you.list.lockOff'),
        ),
        row('export', 'export-variant', '/you/export'),
      ],
    },
    {
      key: 'app',
      title: t('you.list.groupApp'),
      rows: [
        row('account', 'server', '/you/account', accountHint),
        ...(hasSecondLanguage ? [row('language', 'translate', '/you/language')] : []),
      ],
    },
  ];

  return (
    <ScreenScrollView testID="you-list" contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={{ paddingHorizontal: 24, marginBottom: 8 }}>
        <Text variant="headlineSmall">{t('you.title')}</Text>
      </View>
      {rejected.visible ? (
        <View style={{ paddingHorizontal: 24, marginTop: 4, marginBottom: 8 }}>
          <RejectedChangesNotice />
        </View>
      ) : null}
      {groups.map((g, i) => (
        <View key={g.key}>
          <SectionHeader top={i === 0 ? 8 : 24}>{g.title}</SectionHeader>
          {g.rows.map((r) => (
            <List.Item
              key={r.key}
              testID={ROW_TEST_IDS[r.key]}
              // The icon sits on the 24dp edge (Paper adds 16dp on its left; 8 more makes 24 with
              // the section label and the title) and the chevron keeps Paper's 24dp on the right.
              style={{ paddingLeft: SCREEN_INSET - 16 }}
              title={r.label}
              description={r.hint}
              // Two lines: at large font scales the host, reminder lines and blur note must not be cut.
              descriptionNumberOfLines={2}
              left={(p) => <List.Icon {...p} icon={r.icon} />}
              right={(p) =>
                r.toggle ? (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch
                      testID={r.toggle.testID}
                      accessibilityLabel={r.toggle.label}
                      importantForAccessibility="no"
                      value={r.toggle.value}
                      onValueChange={r.toggle.onChange}
                    />
                  </View>
                ) : (
                  <List.Icon {...p} icon="chevron-right" />
                )
              }
              accessibilityRole={r.toggle ? 'switch' : undefined}
              accessibilityState={r.toggle ? { checked: r.toggle.value } : undefined}
              onPress={() =>
                r.toggle ? r.toggle.onChange(!r.toggle.value) : r.href && router.push(r.href)
              }
            />
          ))}
        </View>
      ))}
    </ScreenScrollView>
  );
}
