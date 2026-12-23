import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Index N holds the SQL that upgrades the schema to `user_version` N + 1.
 * Never edit a shipped entry; append a new one.
 */
const MIGRATIONS: string[] = [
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
];

async function readVersion(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/** Apply pending migrations, each together with its version bump in one transaction. */
export async function migrate(db: SQLiteDatabase, isWeb: boolean): Promise<void> {
  for (let v = await readVersion(db); v < MIGRATIONS.length; v += 1) {
    const sql = `${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`;
    // Exclusive transactions are not available on web.
    if (isWeb) {
      await db.withTransactionAsync(() => db.execAsync(sql));
    } else {
      await db.withExclusiveTransactionAsync((txn) => txn.execAsync(sql));
    }
  }
}
