import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';

export async function getNotificationPermission(): Promise<'granted' | 'denied'> {
  const r = await Notifications.getPermissionsAsync();
  return r.granted ? 'granted' : 'denied';
}

/** Asks (Android 13+ shows the system dialog once; afterwards it resolves 'denied' without one). */
export async function requestNotificationPermission(): Promise<'granted' | 'denied'> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return 'granted';
  const r = await Notifications.requestPermissionsAsync();
  return r.granted ? 'granted' : 'denied';
}

/** False when the user revoked "Alarms & reminders" (Android 12 only); reminders then fire inexactly. */
export async function canScheduleExact(): Promise<boolean> {
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  } catch {
    return true;
  }
}

/** Opens the system "Alarms & reminders" screen for this app. */
export async function openExactAlarmSettings(): Promise<void> {
  try {
    await Notifications.requestExactAlarmPermissionsAsync();
  } catch {
    await Linking.openSettings();
  }
}
