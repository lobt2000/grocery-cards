import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

export const SALE_CHANNEL_ID = 'sale-alerts';

// Module scope, so notifications also show while the app is in the foreground.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(SALE_CHANNEL_ID, {
    name: 'Акції',
    importance: AndroidImportance.HIGH,
  });
}

function isAllowed(p: Notifications.NotificationPermissionsStatus): boolean {
  return p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

export async function getNotifyPermissionGranted(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  return isAllowed(await Notifications.getPermissionsAsync());
}

/** Shows the OS prompt if still possible. Resolves to whether notifications are allowed. */
export async function ensureNotifyPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  // Android 13+ shows no prompt until a channel exists.
  await ensureAndroidChannel();
  if (await getNotifyPermissionGranted()) return true;
  return isAllowed(await Notifications.requestPermissionsAsync());
}
