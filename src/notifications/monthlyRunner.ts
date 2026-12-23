import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getMonthlySpend, getPurchaseRows } from '../db/insights';
import { singleFlight } from '../util/singleFlight';
import { buildMonthlySummary, previousMonthKey, topItemsForMonth } from './monthly';
import { getNotifyPermissionGranted } from './permissions';
import { presentMonthly } from './presenter';
import { getNotifySettings } from './settings';

const LAST_SENT_KEY = 'monthlySummary.lastMonth.v1';

/**
 * Sends «Підсумок місяця» for last month once (first run on/after the 1st: background task or
 * opening the app). Never throws.
 */
export function runMonthlySummary(now: Date = new Date()): Promise<boolean> {
  return singleFlight('monthly-summary', async () => {
    if (Platform.OS === 'web') return false;
    try {
      const settings = await getNotifySettings();
      if (!settings.monthly || !(await getNotifyPermissionGranted())) return false;
      const lastSentMonth = await AsyncStorage.getItem(LAST_SENT_KEY);
      if (lastSentMonth == null) {
        // First run after install/update: start with the next month instead of reporting an old one.
        await AsyncStorage.setItem(LAST_SENT_KEY, previousMonthKey(now));
        return false;
      }
      const spend = await getMonthlySpend(3);
      const probe = buildMonthlySummary({ spend, topItems: [], now, lastSentMonth });
      if (!probe) return false;
      const topItems = topItemsForMonth(await getPurchaseRows(), probe.month, 3);
      const summary = buildMonthlySummary({ spend, topItems, now, lastSentMonth })!;
      if (!(await presentMonthly(summary.title, summary.body))) return false;
      await AsyncStorage.setItem(LAST_SENT_KEY, summary.month);
      return true;
    } catch (e) {
      console.warn('[monthly] summary failed', e);
      return false;
    }
  });
}
