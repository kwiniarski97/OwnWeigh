import * as Notifications from 'expo-notifications';
import { File, Paths } from 'expo-file-system';
import { cancelAllReminders } from '../reminders/scheduler';
import { stopAllReminderRunners } from '../reminders/runner';
import { removeAllPhotoFolders } from '../features/photos/photo-files-native';
import { purgeDeviceTraces } from './purge';

/** The production wiring of purgeDeviceTraces: runs at sign-out and when the app starts signed out. */
export function purgeDeviceTracesNative(): Promise<void> {
  return purgeDeviceTraces({
    stopReminderRuns: stopAllReminderRunners,
    cancelReminders: cancelAllReminders,
    dismissNotifications: async () => {
      await Notifications.dismissAllNotificationsAsync();
    },
    listCacheFiles: () => Paths.cache.list().filter((i): i is File => i instanceof File),
    removePhotoFolders: removeAllPhotoFolders,
  });
}
