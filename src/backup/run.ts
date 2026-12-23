import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getDb, withWriteLock, withWriteTransaction } from '../db/database';
import { rebuildItemStats } from '../db/frequency';
import { syncBackgroundRegistration } from '../notifications/backgroundTask';
import { loadPriceAlerts, replacePriceAlerts } from '../notifications/priceAlertStore';
import { getNotifySettings, setNotifySettings } from '../notifications/settings';
import { exportBackup, importBackup, parseBackup, type ImportCounts } from './data';

/** Writes the backup JSON to the cache and opens the share sheet. */
export async function exportAndShare(now: Date = new Date()): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Надсилання файлів недоступне на цьому пристрої');
  const [priceAlerts, notifySettings] = await Promise.all([loadPriceAlerts(), getNotifySettings()]);
  // Export may create the product_links table: keep it inside the write lock.
  const backup = await withWriteLock(async () => exportBackup(await getDb(), { priceAlerts, notifySettings }, now));
  const file = new File(Paths.cache, `grocery-cards-backup-${now.toISOString().slice(0, 10)}.json`);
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
  const backup = parseBackup(await new File(picked.assets[0].uri).text());

  const counts = await withWriteTransaction((txn) => importBackup(txn, backup));

  // Price alerts: add the ones this phone doesn't have.
  const alerts = await loadPriceAlerts();
  const have = new Set(alerts.map((a) => a.key));
  const added = backup.priceAlerts.filter((a) => !have.has(a.key));
  if (added.length) await replacePriceAlerts([...alerts, ...added]);
  // Notification choices: only on a phone where they were never set.
  const local = await getNotifySettings();
  if (!local.prompted && backup.notifySettings) await setNotifySettings(backup.notifySettings);
  await syncBackgroundRegistration();

  if (counts.receipts) await rebuildItemStats();
  return counts;
}
