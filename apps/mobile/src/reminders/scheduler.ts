import * as Notifications from 'expo-notifications';
import i18n from '../i18n';
import { formatMg } from '../i18n/format';
import type { PlannedNotification } from './plan';

export const CHANNEL_ID = 'reminders';

/** Creates the Android channel; safe to call on every start. */
export async function ensureChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: i18n.t('notification.channel'),
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Shows reminders while the app is in the foreground too. */
export function installForegroundHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
  });
}

function textFor(n: PlannedNotification): { title: string; body: string } {
  const key = n.kind === 'shot_follow_up' ? 'shotFollowUp' : n.kind;
  const name = n.params.name ?? '';
  if (n.kind === 'shot' || n.kind === 'shot_follow_up') {
    const dose = n.params.doseMg !== undefined ? formatMg(Number(n.params.doseMg)) : null;
    return {
      title: i18n.t(`notification.${key}.title`),
      body:
        dose !== null
          ? i18n.t(`notification.${key}.body`, { name, dose })
          : i18n.t(`notification.${key}.bodyNoDose`, { name }),
    };
  }
  return { title: i18n.t(`notification.${key}.title`), body: i18n.t(`notification.${key}.body`) };
}

export async function cancelAllReminders(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/** Idempotent: cancels everything, then schedules the plan. */
export async function rescheduleAll(
  plan: PlannedNotification[],
  /** Checked between items so a sign-out during a run stops it. */
  isStale: () => boolean = () => false,
): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const n of plan) {
    if (isStale()) return;
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: { ...textFor(n), data: { url: n.url, ...n.params } },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: n.at,
        channelId: CHANNEL_ID,
      },
    });
  }
}
