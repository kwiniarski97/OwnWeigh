/** Prefix of the export files written to the cache directory (see export/share.ts). */
export const EXPORT_PREFIX = 'ownweigh-export-';

export type PurgeDeps = {
  /** Waits for a reminder reschedule in flight, so nothing is scheduled after the cancel. */
  stopReminderRuns: () => Promise<void>;
  cancelReminders: () => Promise<void>;
  /** Removes reminders already delivered to the notification tray. */
  dismissNotifications: () => Promise<void>;
  listCacheFiles: () => { name: string; delete: () => void }[];
  /** Deletes every account's photo folders (own, shared cache, staging). Only one account is ever signed in. */
  removePhotoFolders: () => void;
};

/**
 * Removes this account's data that lives outside its database: scheduled and delivered reminders, cached
 * export files and photo files. Every step runs even if an earlier one fails; the first failure is rethrown at the end.
 */
export async function purgeDeviceTraces(deps: PurgeDeps): Promise<void> {
  let failure: unknown = null;
  const step = async (fn: () => void | Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      failure ??= e;
    }
  };
  await step(() => deps.stopReminderRuns());
  await step(() => deps.cancelReminders());
  await step(() => deps.dismissNotifications());
  let files: ReturnType<PurgeDeps['listCacheFiles']> = [];
  await step(() => {
    files = deps.listCacheFiles();
  });
  for (const f of files) {
    if (f.name.startsWith(EXPORT_PREFIX)) await step(() => f.delete());
  }
  await step(() => deps.removePhotoFolders());
  if (failure !== null) throw failure instanceof Error ? failure : new Error('purge failed');
}
