import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getMonthlySpend, getPurchaseRows } from '../db/insights';
import { syncAllReceipts } from '../sync/receipts';
import { singleFlight } from '../util/singleFlight';
import { runMonthlySummaryWith } from './monthly';
import { getNotifyPermissionGranted } from './permissions';
import { presentText } from './presenter';
import { getNotifySettings } from './settings';

const LAST_SENT_KEY = 'monthlySummary.lastMonth.v1';
/** Every opening of the app asks; a try syncs all receipts, so repeat a postponed one hourly at most. */
const RETRY_MS = 60 * 60_000;
let lastSyncAt = 0;

/**
 * Sends «Підсумок місяця» for last month once (first run on/after the 1st: background task or
 * opening the app). Syncs receipts first so late ones count. Never throws.
 */
export function runMonthlySummary(now: Date = new Date()): Promise<boolean> {
  return singleFlight('monthly-summary', async () => {
    if (Platform.OS === 'web' || Math.abs(now.getTime() - lastSyncAt) < RETRY_MS) return false;
    try {
      return await runMonthlySummaryWith(
        {
          enabled: async () => (await getNotifySettings()).monthly && (await getNotifyPermissionGranted()),
          getLastSent: () => AsyncStorage.getItem(LAST_SENT_KEY),
          setLastSent: (m) => AsyncStorage.setItem(LAST_SENT_KEY, m),
          syncReceipts: async () => {
            lastSyncAt = now.getTime();
            return (await syncAllReceipts({ rebuildStats: false })).failed.length === 0;
          },
          getSpend: () => getMonthlySpend(3),
          getRows: getPurchaseRows,
          present: presentText,
        },
        now,
      );
    } catch (e) {
      console.warn('[monthly] summary failed', e);
      return false;
    }
  });
}
