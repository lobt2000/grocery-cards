import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { DIGEST_TITLE, formatDigestBody, formatImmediateBody, IMMEDIATE_TITLE } from './copy';
import { SALE_NOTIFY_DATA } from './payload';
import { ensureAndroidChannel, SALE_CHANNEL_ID } from './permissions';
import type { SaleChange } from './types';

async function present(title: string, body: string): Promise<boolean> {
  try {
    await ensureAndroidChannel();
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: { ...SALE_NOTIFY_DATA } },
      // Both forms fire immediately; on Android the trigger carries the channel.
      trigger: Platform.OS === 'android' ? { channelId: SALE_CHANNEL_ID } : null,
    });
    return true;
  } catch (e) {
    console.warn('[sale-notify] could not present notification', e);
    return false;
  }
}

export async function presentImmediate(changes: SaleChange[]): Promise<boolean> {
  if (!changes.length) return false;
  return present(IMMEDIATE_TITLE, formatImmediateBody(changes));
}

/** Any single text notification (monthly summary, price alert). */
export function presentText(title: string, body: string): Promise<boolean> {
  return present(title, body);
}

export async function presentDigest(count: number, names: string[]): Promise<boolean> {
  if (count <= 0) return false;
  return present(DIGEST_TITLE, formatDigestBody(count, names));
}
