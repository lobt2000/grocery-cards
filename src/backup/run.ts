import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { dayKey } from '../db/insightsMath';
import { getDb, withWriteLock, withWriteTransaction } from '../db/database';
import { rebuildItemStats } from '../db/frequency';
import { syncBackgroundRegistration } from '../notifications/backgroundTask';
import { loadPriceAlerts, updatePriceAlerts } from '../notifications/priceAlertStore';
import { getNotifySettings, setNotifySettings } from '../notifications/settings';
import {
  exportBackup,
  importBackup,
  mergeRestoredAlerts,
  parseBackup,
  restoredNotifySettings,
  type ImportCounts,
} from './data';

const EXPORT_NAME = /^grocery-cards-backup-.*\.json$/;

/** Best effort: these files hold the whole purchase history, so none should stay longer than needed. */
function discard(file: { delete(): void }): void {
  try {
    file.delete();
  } catch {
    // the system clears the cache anyway
  }
}

/** Writes the backup JSON to the cache and opens the share sheet. */
export async function exportAndShare(now: Date = new Date()): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Надсилання файлів недоступне на цьому пристрої');
  const [priceAlerts, notifySettings] = await Promise.all([loadPriceAlerts(), getNotifySettings()]);
  // Export may create the product_links table: keep it inside the write lock.
  const backup = await withWriteLock(async () => exportBackup(await getDb(), { priceAlerts, notifySettings }, now));
  // Earlier exports go now, not right after sharing: the receiving app may still be reading one.
  for (const f of Paths.cache.list()) if (EXPORT_NAME.test(f.name)) discard(f);
  const file = new File(Paths.cache, `grocery-cards-backup-${dayKey(now)}.json`);
  file.create({ overwrite: true });
  await file.write(JSON.stringify(backup));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Резервна копія Grocery Cards' });
}

/** Picks a backup and merges it in. Null when the user cancelled the picker. */
export async function pickAndRestore(): Promise<ImportCounts | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    // Some file providers report JSON as text or a generic type.
    type: ['application/json', 'text/plain', 'application/octet-stream'],
    copyToCacheDirectory: true,
  });
  if (picked.canceled || !picked.assets?.length) return null;
  const copy = new File(picked.assets[0].uri);
  const backup = parseBackup(await copy.text().finally(() => discard(copy)));

  const counts = await withWriteTransaction((txn) => importBackup(txn, backup));

  // Price alerts: add the ones this phone doesn't have.
  if (backup.priceAlerts.length) {
    await updatePriceAlerts((alerts) => mergeRestoredAlerts(alerts, backup.priceAlerts));
  }
  // Notification choices: only on a phone where they were never set.
  const settings = restoredNotifySettings(await getNotifySettings(), backup.notifySettings);
  if (settings) await setNotifySettings(settings);
  await syncBackgroundRegistration();

  if (counts.receipts) await rebuildItemStats();
  return counts;
}
