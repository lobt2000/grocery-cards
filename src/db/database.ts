import * as SQLite from 'expo-sqlite';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('grocery-cards.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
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
        CREATE TABLE IF NOT EXISTS often_buy_cache (
          norm_name TEXT NOT NULL,
          store TEXT NOT NULL CHECK (store IN ('silpo', 'atb')),
          variants_json TEXT NOT NULL DEFAULT '[]',
          is_miss INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (norm_name, store)
        );
      `);
      await migrateSchema(db);
      return db;
    })();
  }
  return dbPromise;
}

async function migrateSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(item_stats)`);
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('pinned_at')) {
    await db.execAsync(`ALTER TABLE item_stats ADD COLUMN pinned_at TEXT`);
  }
  if (!names.has('starred_at')) {
    await db.execAsync(`ALTER TABLE item_stats ADD COLUMN starred_at TEXT`);
  }
  if (!names.has('bookmarked_at')) {
    await db.execAsync(`ALTER TABLE item_stats ADD COLUMN bookmarked_at TEXT`);
  }
  if (!names.has('hidden_from_often_at')) {
    await db.execAsync(`ALTER TABLE item_stats ADD COLUMN hidden_from_often_at TEXT`);
  }
  // One-time: old pin → star (bookmark not inferred)
  await db.execAsync(`
    UPDATE item_stats
    SET starred_at = pinned_at
    WHERE pinned_at IS NOT NULL
      AND (starred_at IS NULL OR starred_at = '')
  `);
}

export type StoreId = 'silpo' | 'atb';

export type ReceiptInput = {
  store: StoreId;
  externalId: string;
  boughtAt?: string | null;
  totalCents?: number | null;
  rawJson?: string | null;
  items?: Array<{
    name: string;
    qty?: number | null;
    unitPriceCents?: number | null;
    productKey?: string | null;
  }>;
};

/** Insert or refresh a receipt. Returns true when a new row was inserted. */
export async function upsertReceipt(input: ReceiptInput): Promise<boolean> {
  const db = await getDb();
  const existing = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM receipts WHERE store = ? AND external_id = ?`,
    input.store,
    input.externalId,
  );

  if (existing) {
    // Fast re-sync: keep existing line items if present (biggest sync cost).
    const itemCount = await db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) as c FROM receipt_items WHERE receipt_id = ?`,
      existing.id,
    );
    const hasItems = (itemCount?.c ?? 0) > 0;

    await db.runAsync(
      `UPDATE receipts SET bought_at = ?, total_cents = ?, raw_json = ? WHERE id = ?`,
      input.boughtAt ?? null,
      input.totalCents ?? null,
      input.rawJson ?? null,
      existing.id,
    );

    if (input.items?.length && !hasItems) {
      for (const item of input.items) {
        await db.runAsync(
          `INSERT INTO receipt_items (receipt_id, name, qty, unit_price_cents, product_key)
           VALUES (?, ?, ?, ?, ?)`,
          existing.id,
          item.name,
          item.qty ?? null,
          item.unitPriceCents ?? null,
          item.productKey ?? null,
        );
      }
    }
    return false;
  }

  const result = await db.runAsync(
    `INSERT INTO receipts (store, external_id, bought_at, total_cents, raw_json)
     VALUES (?, ?, ?, ?, ?)`,
    input.store,
    input.externalId,
    input.boughtAt ?? null,
    input.totalCents ?? null,
    input.rawJson ?? null,
  );
  if (result.changes === 0) return false;

  const row = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM receipts WHERE store = ? AND external_id = ?`,
    input.store,
    input.externalId,
  );
  if (!row || !input.items?.length) return true;

  for (const item of input.items) {
    await db.runAsync(
      `INSERT INTO receipt_items (receipt_id, name, qty, unit_price_cents, product_key)
       VALUES (?, ?, ?, ?, ?)`,
      row.id,
      item.name,
      item.qty ?? null,
      item.unitPriceCents ?? null,
      item.productKey ?? null,
    );
  }
  return true;
}

export async function setSyncState(
  store: StoreId,
  patch: { cursor?: string | null; lastOkAt?: string | null; lastError?: string | null },
): Promise<void> {
  const db = await getDb();
  const existing = await db.getFirstAsync<{ cursor: string | null; last_ok_at: string | null; last_error: string | null }>(
    `SELECT cursor, last_ok_at, last_error FROM sync_state WHERE store = ?`,
    store,
  );
  await db.runAsync(
    `INSERT INTO sync_state (store, cursor, last_ok_at, last_error) VALUES (?, ?, ?, ?)
     ON CONFLICT(store) DO UPDATE SET
       cursor = excluded.cursor,
       last_ok_at = excluded.last_ok_at,
       last_error = excluded.last_error`,
    store,
    patch.cursor !== undefined ? patch.cursor : existing?.cursor ?? null,
    patch.lastOkAt !== undefined ? patch.lastOkAt : existing?.last_ok_at ?? null,
    patch.lastError !== undefined ? patch.lastError : existing?.last_error ?? null,
  );
}

export async function getSyncState(store: StoreId) {
  const db = await getDb();
  return db.getFirstAsync<{ cursor: string | null; last_ok_at: string | null; last_error: string | null }>(
    `SELECT cursor, last_ok_at, last_error FROM sync_state WHERE store = ?`,
    store,
  );
}

export async function countReceipts(store?: StoreId): Promise<number> {
  const db = await getDb();
  if (store) {
    const row = await db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) as c FROM receipts WHERE store = ?`,
      store,
    );
    return row?.c ?? 0;
  }
  const row = await db.getFirstAsync<{ c: number }>(`SELECT COUNT(*) as c FROM receipts`);
  return row?.c ?? 0;
}
