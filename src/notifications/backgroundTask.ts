import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { refreshCardsWidget } from '../widget/refresh';
import { runMonthlySummary } from './monthlyRunner';
import { loadPriceAlerts } from './priceAlertStore';
import { getNotifyPermissionGranted } from './permissions';
import { runSaleNotifyCycle } from './runner';
import { getNotifySettings, type NotifySettings } from './settings';

export const SALE_NOTIFY_TASK = 'sale-notify-background';
const MINIMUM_INTERVAL_MINUTES = 60;

// Must stay in module scope (imported by index.ts) so it exists on headless launches.
TaskManager.defineTask(SALE_NOTIFY_TASK, async () => {
  // Independent steps: a failed sale check must not skip the monthly summary or the widget.
  let ok = true;
  for (const [name, step] of [
    ['sale cycle', () => runSaleNotifyCycle()],
    ['monthly summary', () => runMonthlySummary()],
    ['widget', () => refreshCardsWidget()],
  ] as const) {
    try {
      await step();
    } catch (e) {
      ok = false;
      console.warn(`[sale-notify] background ${name} failed`, e);
    }
  }
  return ok ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed;
});

export async function registerSaleNotifyTask(): Promise<void> {
  if (Platform.OS === 'web') return;
  await BackgroundTask.registerTaskAsync(SALE_NOTIFY_TASK, {
    minimumInterval: MINIMUM_INTERVAL_MINUTES,
  });
}

export async function unregisterSaleNotifyTask(): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!(await TaskManager.isTaskRegisteredAsync(SALE_NOTIFY_TASK))) return;
  await BackgroundTask.unregisterTaskAsync(SALE_NOTIFY_TASK);
}

/**
 * Registers the task if a toggle is on and permission is granted, otherwise removes it.
 * Never throws (background tasks are unavailable in Expo Go).
 */
export async function syncBackgroundRegistration(settings?: NotifySettings): Promise<void> {
  try {
    const s = settings ?? (await getNotifySettings());
    const wanted = s.immediate || s.digest || s.monthly || (await loadPriceAlerts()).length > 0;
    if (wanted && (await getNotifyPermissionGranted())) {
      await registerSaleNotifyTask();
    } else {
      await unregisterSaleNotifyTask();
    }
  } catch (e) {
    console.warn('[sale-notify] background registration failed', e);
  }
}
