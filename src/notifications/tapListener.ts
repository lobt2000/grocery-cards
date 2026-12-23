import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { isSaleNotifyData, type SaleNotifyData } from './payload';

/**
 * Calls `onTap` when a sale notification is tapped, including the tap that launched
 * the app. Subscribe only once navigation is ready. Returns an unsubscribe function.
 */
export function addSaleNotifyTapListener(onTap: (data: SaleNotifyData) => void): () => void {
  if (Platform.OS === 'web') return () => {};

  const handle = (response: Notifications.NotificationResponse) => {
    const data: unknown = response.notification.request.content.data;
    if (!isSaleNotifyData(data)) return;
    // Otherwise the same tap is replayed on the next subscribe.
    Notifications.clearLastNotificationResponse();
    onTap(data);
  };

  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  const last = Notifications.getLastNotificationResponse();
  if (last) handle(last);
  return () => sub.remove();
}
