import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NotifySettings } from './types';

export type { NotifySettings } from './types';

const KEY = 'saleNotify.settings.v1';
const DEFAULTS: NotifySettings = { immediate: false, digest: false, monthly: true, prompted: false };

/** Never throws: unreadable storage means "everything off". */
export async function getNotifySettings(): Promise<NotifySettings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function setNotifySettings(
  partial: Partial<NotifySettings>,
): Promise<NotifySettings> {
  const next = { ...(await getNotifySettings()), ...partial };
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
