import type { SQLiteDatabase } from 'expo-sqlite';
import { isCancelledOrder } from '../silpo/orderStatus';
import { normalizeItemName } from '../util/itemName';

/**
 * Index N holds the SQL that upgrades the schema to `user_version` N + 1.
 * Never edit a shipped entry; append a new one.
 */
/** SQL, or a function that inspects the schema first and returns the SQL to run. */
type Migration = string | ((db: SQLiteDatabase) => Promise<string>);

/** `ALTER TABLE … ADD COLUMN` only for missing columns (pre-versioning builds may have them). */
async function addMissingColumns(
  db: SQLiteDatabase,
  table: string,
  columns: Record<string, string>,
): Promise<string> {
  const existing = new Set(
    (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name),
  );
  return Object.entries(columns)
    .filter(([name]) => !existing.has(name))
    .map(([name, type]) => `ALTER TABLE ${table} ADD COLUMN ${name} ${type};`)
    .join('\n');
}

const sqlText = (v: string | null) => (v == null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);

/**
 * Branch builds kept flags on item_stats keyed by *their* norm_name, whose normalization turned
 * apostrophes into spaces (ours drops them). Re-key from display_name so the flags still match
 * after the next stats rebuild. Reads the schema itself: our own builds never had these columns.
 */
async function copyBranchFlags(db: SQLiteDatabase): Promise<string> {
  const cols = new Set(
    (await db.getAllAsync<{ name: string }>('PRAGMA table_info(item_stats)')).map((c) => c.name),
  );
  if (!cols.has('starred_at')) return ''; // our own builds: nothing to copy
  const rows = await db.getAllAsync<{
    display_name: string;
    starred: string | null;
    bookmarked_at: string | null;
    hidden_from_often_at: string | null;
  }>(
    `SELECT display_name, COALESCE(NULLIF(starred_at, ''), pinned_at) AS starred,
            bookmarked_at, hidden_from_often_at
     FROM item_stats
     WHERE COALESCE(starred_at, pinned_at, bookmarked_at, hidden_from_often_at) IS NOT NULL`,
  );
  return rows
    .map((r) => {
      const norm = normalizeItemName(r.display_name);
      if (!norm) return '';
      return `INSERT OR IGNORE INTO item_flags (norm_name, starred_at, bookmarked_at, hidden_from_often_at)
        VALUES (${sqlText(norm)}, ${sqlText(r.starred)}, ${sqlText(r.bookmarked_at)}, ${sqlText(r.hidden_from_often_at)});`;
    })
    .join('\n');
}

/** Silpo orders saved before cancelled ones were filtered: cancelled by status, or without products. */
async function dropCancelledOrders(db: SQLiteDatabase): Promise<string> {
  const rows = await db.getAllAsync<{ id: number; raw_json: string | null; items: number }>(
    `SELECT r.id, r.raw_json, (SELECT COUNT(*) FROM receipt_items i WHERE i.receipt_id = r.id) AS items
     FROM receipts r WHERE r.store = 'silpo'`,
  );
  const cancelled = (raw: string | null) => {
    try {
      return raw != null && isCancelledOrder(JSON.parse(raw));
    } catch {
      return false;
    }
  };
  const ids = rows.filter((r) => r.items === 0 || cancelled(r.raw_json)).map((r) => r.id);
  if (!ids.length) return '';
  return `DELETE FROM receipt_items WHERE receipt_id IN (${ids.join(',')});
    DELETE FROM receipts WHERE id IN (${ids.join(',')});`;
}

const MIGRATIONS: Migration[] = [
  // v1: the original schema. IF NOT EXISTS leaves pre-versioning installs untouched.
  `
  CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store TEXT NOT NULL CHECK (store IN ('silpo', 'atb')),
    external_id TEXT NOT NULL,
    bought_at TEXT,
    total_cents INTEGER,
    raw_json TEXT,
    UNIQUE(store, external_id)
  );
  CREATE TABLE IF NOT EXISTS receipt_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    qty REAL,
    unit_price_cents INTEGER,
    product_key TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON receipt_items(receipt_id);
  CREATE TABLE IF NOT EXISTS sync_state (
    store TEXT PRIMARY KEY CHECK (store IN ('silpo', 'atb')),
    cursor TEXT,
    last_ok_at TEXT,
    last_error TEXT
  );
  CREATE TABLE IF NOT EXISTS item_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    norm_name TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    buy_count INTEGER NOT NULL DEFAULT 0,
    receipt_count INTEGER NOT NULL DEFAULT 0,
    last_bought_at TEXT,
    last_price_cents INTEGER,
    silpo_count INTEGER NOT NULL DEFAULT 0,
    atb_count INTEGER NOT NULL DEFAULT 0,
    product_key TEXT
  );
  `,
  // v2: diagnostics log and an index matching the receipt list ordering.
  `
  CREATE TABLE IF NOT EXISTS diagnostics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store TEXT NOT NULL,
    at TEXT NOT NULL,
    summary TEXT NOT NULL,
    sample TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_receipts_recent ON receipts(COALESCE(bought_at, '') DESC, id DESC);
  `,
  // v3: «Часто купую» user flags + catalog cache for often-buy prices.
  // Flags live in their own table so the item_stats rebuild never touches them. Builds of the
  // local-apk branch stored them as item_stats columns without a version bump: ensure those
  // columns exist (so the copy below is valid), then copy them over.
  async (db) => `
  ${await addMissingColumns(db, 'item_stats', {
    pinned_at: 'TEXT',
    starred_at: 'TEXT',
    bookmarked_at: 'TEXT',
    hidden_from_often_at: 'TEXT',
  })}
  CREATE TABLE IF NOT EXISTS item_flags (
    norm_name TEXT PRIMARY KEY,
    starred_at TEXT,
    bookmarked_at TEXT,
    hidden_from_often_at TEXT
  );
  ${await copyBranchFlags(db)}
  CREATE TABLE IF NOT EXISTS often_buy_cache (
    norm_name TEXT NOT NULL,
    store TEXT NOT NULL CHECK (store IN ('silpo', 'atb')),
    variants_json TEXT NOT NULL DEFAULT '[]',
    is_miss INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (norm_name, store)
  );
  -- Rows written by branch builds have another shape (no productKeys); it is only a cache.
  DELETE FROM often_buy_cache;
  `,
  // v4: matching rework (Silpo pack sizes, brand fields, per-chain search queries). Cached hits lack
  // pack sizes and cached misses came from the old search strings, so drop the cache.
  `DELETE FROM often_buy_cache;`,
  // v5: shopping list — only user actions (manual items, ticks, snoozes); auto rows come from
  // purchase predictions at read time.
  `CREATE TABLE IF NOT EXISTS shopping_items (
    source TEXT NOT NULL CHECK (source IN ('auto', 'manual')),
    norm_name TEXT NOT NULL,
    display_name TEXT NOT NULL,
    checked_at TEXT,
    snoozed_until TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (source, norm_name)
  );`,
  // v6: cut-off receipt names now match the catalog product that continues them; cached misses
  // (kept 24 h) came from the old rule.
  `DELETE FROM often_buy_cache;`,
  // v7: generic JSON cache rows — the last complete sale list, ATB promo index, Silpo promo details.
  `CREATE TABLE IF NOT EXISTS kv_cache (
    key TEXT PRIMARY KEY NOT NULL,
    json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  // v8: one picture per purchased item (null image_url = looked up, none found).
  `CREATE TABLE IF NOT EXISTS item_images (
    norm_name TEXT PRIMARY KEY NOT NULL,
    image_url TEXT,
    checked_at TEXT NOT NULL
  );`,
  // v9: shop + price of a list item picked from a catalog (JSON, see shopping/picked.ts).
  (db) => addMissingColumns(db, 'shopping_items', { picked: 'TEXT' }),
  // v10: cancelled Silpo orders are not purchases.
  dropCancelledOrders,
];

async function readVersion(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/** Apply pending migrations, each together with its version bump in one transaction. */
export async function migrate(db: SQLiteDatabase, isWeb: boolean): Promise<void> {
  for (let v = await readVersion(db); v < MIGRATIONS.length; v += 1) {
    const step = MIGRATIONS[v];
    const body = typeof step === 'string' ? step : await step(db);
    const sql = `${body}\nPRAGMA user_version = ${v + 1};`;
    // Exclusive transactions are not available on web.
    if (isWeb) {
      await db.withTransactionAsync(() => db.execAsync(sql));
    } else {
      await db.withExclusiveTransactionAsync((txn) => txn.execAsync(sql));
    }
  }
}
