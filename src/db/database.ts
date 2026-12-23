import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { createSerialQueue } from '../util/singleFlight';
import { migrate } from './migrations';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    const opening = (async () => {
      const db = await SQLite.openDatabaseAsync('grocery-cards.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
      `);
      await migrate(db, Platform.OS === 'web');
      return db;
    })();
    // Don't cache a failed open forever — let the next call retry.
    opening.catch(() => {
      if (dbPromise === opening) dbPromise = null;
    });
    dbPromise = opening;
  }
  return dbPromise;
}

/**
 * Serializes database writes. An exclusive transaction runs on its own connection, so a
 * write issued elsewhere while it is open fails with "database is locked". Not re-entrant.
 */
export const withWriteLock = createSerialQueue();

/**
 * Run `task` in an exclusive transaction; every query inside must use `txn`.
 * Make the first statement a write so the transaction cannot hold a stale read snapshot.
 * `PRAGMA foreign_keys` is off on the transaction's connection, so don't rely on cascades here.
 */
export function withWriteTransaction<T>(
  task: (txn: SQLite.SQLiteDatabase) => Promise<T>,
): Promise<T> {
  return withWriteLock(async () => {
    const db = await getDb();
    let result!: T;
    if (Platform.OS === 'web') {
      await db.withTransactionAsync(async () => {
        result = await task(db);
      });
    } else {
      await db.withExclusiveTransactionAsync(async (txn) => {
        await txn.execAsync('PRAGMA busy_timeout = 2000');
        result = await task(txn);
      });
    }
    return result;
  });
}

export type StoreId = 'silpo' | 'atb';

export type ReceiptInput = {
  store: StoreId;
  externalId: string;
  boughtAt?: string | null;
  totalCents?: number | null;
  rawJson?: string | null;
  items?: {
    name: string;
    qty?: number | null;
    unitPriceCents?: number | null;
    productKey?: string | null;
  }[];
};

async function writeReceipt(txn: SQLite.SQLiteDatabase, input: ReceiptInput): Promise<boolean> {
  const values = [input.boughtAt ?? null, input.totalCents ?? null, input.rawJson ?? null];
  const insert = await txn.runAsync(
    `INSERT INTO receipts (store, external_id, bought_at, total_cents, raw_json)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(store, external_id) DO NOTHING`,
    input.store,
    input.externalId,
    ...values,
  );
  const inserted = insert.changes > 0;
  if (!inserted) {
    await txn.runAsync(
      `UPDATE receipts SET bought_at = ?, total_cents = ?, raw_json = ?
       WHERE store = ? AND external_id = ?`,
      ...values,
      input.store,
      input.externalId,
    );
  }

  const items = input.items;
  if (!items?.length) return inserted;

  const row = await txn.getFirstAsync<{ id: number; c: number }>(
    `SELECT r.id, (SELECT COUNT(*) FROM receipt_items i WHERE i.receipt_id = r.id) AS c
     FROM receipts r WHERE r.store = ? AND r.external_id = ?`,
    input.store,
    input.externalId,
  );
  // Keep complete line items on re-sync (biggest sync cost); refill empty or partial ones.
  if (!row || row.c >= items.length) return inserted;

  if (row.c > 0) await txn.runAsync(`DELETE FROM receipt_items WHERE receipt_id = ?`, row.id);
  const statement = await txn.prepareAsync(
    `INSERT INTO receipt_items (receipt_id, name, qty, unit_price_cents, product_key)
     VALUES (?, ?, ?, ?, ?)`,
  );
  try {
    for (const item of items) {
      await statement.executeAsync(
        row.id,
        item.name,
        item.qty ?? null,
        item.unitPriceCents ?? null,
        item.productKey ?? null,
      );
    }
  } finally {
    await statement.finalizeAsync();
  }
  return inserted;
}

/** Insert or refresh a receipt. Returns true when a new row was inserted. */
export function upsertReceipt(input: ReceiptInput): Promise<boolean> {
  return withWriteTransaction((txn) => writeReceipt(txn, input));
}

/** Bulk `upsertReceipt` in one all-or-nothing transaction; result[i] is true if inputs[i] was new. */
export async function upsertReceipts(inputs: ReceiptInput[]): Promise<boolean[]> {
  if (!inputs.length) return [];
  return withWriteTransaction(async (txn) => {
    const inserted: boolean[] = [];
    for (const input of inputs) inserted.push(await writeReceipt(txn, input));
    return inserted;
  });
}

export function setSyncState(
  store: StoreId,
  patch: { cursor?: string | null; lastOkAt?: string | null; lastError?: string | null },
): Promise<void> {
  return withWriteLock(async () => {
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
  });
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
