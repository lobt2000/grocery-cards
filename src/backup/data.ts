/**
 * Backup file: receipts (+ items), user choices and the shopping list as JSON. Login tokens are
 * never included. Restore merges: existing rows win, nothing is deleted.
 * Functions take the db so tests can use a node:sqlite adapter; app code wraps them in a transaction.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { PRODUCT_LINKS_DDL } from '../db/productLinksSchema';
import type { PriceAlert } from '../notifications/priceAlerts';
import type { NotifySettings } from '../notifications/types';

export const BACKUP_APP = 'grocery-cards';
export const BACKUP_VERSION = 1;

type ItemRow = { name: string; qty: number | null; unit_price_cents: number | null; product_key: string | null };
type ReceiptRow = {
  store: 'silpo' | 'atb';
  external_id: string;
  bought_at: string | null;
  total_cents: number | null;
  raw_json: string | null;
};
type FlagRow = { norm_name: string; starred_at: string | null; bookmarked_at: string | null; hidden_from_often_at: string | null };
type LinkRow = { item_norm: string; store: string; external_key: string; verdict: string; updated_at: string };
type ShoppingRow = {
  source: string;
  norm_name: string;
  display_name: string;
  checked_at: string | null;
  snoozed_until: string | null;
  created_at: string;
  picked?: string | null;
};

export type BackupFile = {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  receipts: (ReceiptRow & { items: ItemRow[] })[];
  itemFlags: FlagRow[];
  productLinks: LinkRow[];
  shopping: ShoppingRow[];
  priceAlerts: PriceAlert[];
  notifySettings: NotifySettings | null;
};

export type ImportCounts = { receipts: number; items: number; flags: number; links: number; shopping: number };

export async function exportBackup(
  db: SQLiteDatabase,
  extras: { priceAlerts: PriceAlert[]; notifySettings: NotifySettings | null },
  now: Date,
): Promise<BackupFile> {
  const receipts = await db.getAllAsync<ReceiptRow & { id: number }>(
    'SELECT id, store, external_id, bought_at, total_cents, raw_json FROM receipts ORDER BY id',
  );
  const items = await db.getAllAsync<ItemRow & { receipt_id: number }>(
    'SELECT receipt_id, name, qty, unit_price_cents, product_key FROM receipt_items ORDER BY id',
  );
  const byReceipt = new Map<number, ItemRow[]>();
  for (const { receipt_id, ...item } of items) {
    const list = byReceipt.get(receipt_id) ?? [];
    list.push(item);
    byReceipt.set(receipt_id, list);
  }
  await db.execAsync(PRODUCT_LINKS_DDL);
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    receipts: receipts.map(({ id, ...r }) => ({ ...r, items: byReceipt.get(id) ?? [] })),
    itemFlags: await db.getAllAsync<FlagRow>(
      'SELECT norm_name, starred_at, bookmarked_at, hidden_from_often_at FROM item_flags',
    ),
    productLinks: await db.getAllAsync<LinkRow>(
      'SELECT item_norm, store, external_key, verdict, updated_at FROM product_links',
    ),
    shopping: await db.getAllAsync<ShoppingRow>(
      'SELECT source, norm_name, display_name, checked_at, snoozed_until, created_at, picked FROM shopping_items ORDER BY created_at, rowid',
    ),
    priceAlerts: extras.priceAlerts,
    notifySettings: extras.notifySettings,
  };
}

const NOT_OURS = 'Файл не схожий на резервну копію Grocery Cards';

/** Validates the file's identity; throws a Ukrainian message for the user. */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(NOT_OURS);
  }
  const f = data as Partial<BackupFile> | null;
  if (!f || typeof f !== 'object' || f.app !== BACKUP_APP) throw new Error(NOT_OURS);
  if (typeof f.version !== 'number' || f.version > BACKUP_VERSION) {
    throw new Error('Копію зроблено новішою версією застосунку — спершу оновіть його');
  }
  if (!Array.isArray(f.receipts)) throw new Error(NOT_OURS);
  for (const list of [f.itemFlags, f.productLinks, f.shopping, f.priceAlerts]) {
    if (list != null && !Array.isArray(list)) throw new Error(NOT_OURS);
  }
  return {
    ...f,
    itemFlags: f.itemFlags ?? [],
    productLinks: f.productLinks ?? [],
    shopping: f.shopping ?? [],
    priceAlerts: f.priceAlerts ?? [],
    notifySettings: f.notifySettings ?? null,
  } as BackupFile;
}

/** Alerts from the file this phone lacks, re-armed (their old «already sent» state means nothing here). */
export function mergeRestoredAlerts(local: PriceAlert[], fromFile: PriceAlert[]): PriceAlert[] {
  const have = new Set(local.map((a) => a.key));
  const added = fromFile.filter((a) => !have.has(a.key)).map((a) => ({ ...a, armed: true }));
  return [...local, ...added];
}

/**
 * The file's notification choices, for a phone where they were never set; null to keep local ones.
 * `prompted` stays false so the app still asks for notification permission on this phone.
 */
export function restoredNotifySettings(
  local: NotifySettings,
  fromFile: NotifySettings | null,
): NotifySettings | null {
  if (local.prompted || !fromFile) return null;
  return { ...fromFile, prompted: false };
}

const changed = (r: unknown) => {
  const c = r as { changes?: number } | undefined;
  return (c?.changes ?? 0) > 0 ? 1 : 0;
};

/** Merge a backup into the db. Existing receipts (store + external id) are skipped with their items. */
export async function importBackup(db: SQLiteDatabase, file: BackupFile): Promise<ImportCounts> {
  const counts: ImportCounts = { receipts: 0, items: 0, flags: 0, links: 0, shopping: 0 };
  for (const r of file.receipts) {
    const existing = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM receipts WHERE store = ? AND external_id = ?',
      r.store,
      r.external_id,
    );
    if (existing) continue;
    await db.runAsync(
      'INSERT INTO receipts (store, external_id, bought_at, total_cents, raw_json) VALUES (?, ?, ?, ?, ?)',
      r.store,
      r.external_id,
      r.bought_at,
      r.total_cents,
      r.raw_json,
    );
    const row = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM receipts WHERE store = ? AND external_id = ?',
      r.store,
      r.external_id,
    );
    counts.receipts += 1;
    for (const i of r.items ?? []) {
      await db.runAsync(
        'INSERT INTO receipt_items (receipt_id, name, qty, unit_price_cents, product_key) VALUES (?, ?, ?, ?, ?)',
        row!.id,
        i.name,
        i.qty,
        i.unit_price_cents,
        i.product_key,
      );
      counts.items += 1;
    }
  }
  for (const f of file.itemFlags) {
    counts.flags += changed(
      await db.runAsync(
        'INSERT OR IGNORE INTO item_flags (norm_name, starred_at, bookmarked_at, hidden_from_often_at) VALUES (?, ?, ?, ?)',
        f.norm_name,
        f.starred_at,
        f.bookmarked_at,
        f.hidden_from_often_at,
      ),
    );
  }
  if (file.productLinks.length) await db.execAsync(PRODUCT_LINKS_DDL);
  for (const l of file.productLinks) {
    counts.links += changed(
      await db.runAsync(
        'INSERT OR IGNORE INTO product_links (item_norm, store, external_key, verdict, updated_at) VALUES (?, ?, ?, ?, ?)',
        l.item_norm,
        l.store,
        l.external_key,
        l.verdict,
        l.updated_at,
      ),
    );
  }
  for (const s of file.shopping) {
    counts.shopping += changed(
      await db.runAsync(
        `INSERT OR IGNORE INTO shopping_items (source, norm_name, display_name, checked_at, snoozed_until, created_at, picked)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        s.source,
        s.norm_name,
        s.display_name,
        s.checked_at,
        s.snoozed_until,
        s.created_at,
        s.picked ?? null, // absent in older backups
      ),
    );
  }
  return counts;
}
