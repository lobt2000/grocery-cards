import { getDb, withWriteLock, withWriteTransaction } from '../db/database';
import type { SaleNotifyMeta, SaleSnapshotRow } from './types';

let schema: Promise<void> | null = null;

async function notifyDb() {
  const db = await getDb();
  // All writes go through the shared lock: a running sync transaction would otherwise
  // make them fail with "database is locked".
  schema ??= withWriteLock(() =>
    db.execAsync(
      `CREATE TABLE IF NOT EXISTS sale_notify_snapshot (
         item_key TEXT PRIMARY KEY NOT NULL,
         name TEXT NOT NULL,
         silpo_sale_cents INTEGER,
         atb_sale_cents INTEGER,
         updated_at TEXT NOT NULL
       );
       CREATE TABLE IF NOT EXISTS sale_notify_meta (
         id INTEGER PRIMARY KEY CHECK (id = 1),
         immediate_count_date TEXT,
         immediate_count INTEGER NOT NULL DEFAULT 0,
         last_digest_date TEXT,
         last_run_at TEXT
       );
       INSERT OR IGNORE INTO sale_notify_meta (id, immediate_count) VALUES (1, 0);`,
    ),
  ).catch((e) => {
    schema = null;
    throw e;
  });
  await schema;
  return db;
}

export async function loadSnapshot(): Promise<SaleSnapshotRow[]> {
  const db = await notifyDb();
  const rows = await db.getAllAsync<{
    item_key: string;
    name: string;
    silpo_sale_cents: number | null;
    atb_sale_cents: number | null;
  }>('SELECT item_key, name, silpo_sale_cents, atb_sale_cents FROM sale_notify_snapshot');
  return rows.map((r) => ({
    itemKey: r.item_key,
    name: r.name,
    silpoSaleCents: r.silpo_sale_cents,
    atbSaleCents: r.atb_sale_cents,
  }));
}

export async function replaceSnapshot(rows: SaleSnapshotRow[]): Promise<void> {
  await notifyDb();
  const now = new Date().toISOString();
  await withWriteTransaction(async (txn) => {
    await txn.runAsync('DELETE FROM sale_notify_snapshot');
    for (const r of rows) {
      await txn.runAsync(
        `INSERT OR REPLACE INTO sale_notify_snapshot
           (item_key, name, silpo_sale_cents, atb_sale_cents, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        r.itemKey,
        r.name,
        r.silpoSaleCents,
        r.atbSaleCents,
        now,
      );
    }
  });
}

export async function loadMeta(): Promise<SaleNotifyMeta> {
  const db = await notifyDb();
  const row = await db.getFirstAsync<{
    immediate_count_date: string | null;
    immediate_count: number;
    last_digest_date: string | null;
    last_run_at: string | null;
  }>(
    `SELECT immediate_count_date, immediate_count, last_digest_date, last_run_at
     FROM sale_notify_meta WHERE id = 1`,
  );
  return {
    immediateCountDate: row?.immediate_count_date ?? null,
    immediateCount: row?.immediate_count ?? 0,
    lastDigestDate: row?.last_digest_date ?? null,
    lastRunAt: row?.last_run_at ?? null,
  };
}

export async function saveMeta(meta: SaleNotifyMeta): Promise<void> {
  const db = await notifyDb();
  await withWriteLock(() =>
    db.runAsync(
      `UPDATE sale_notify_meta
       SET immediate_count_date = ?, immediate_count = ?, last_digest_date = ?, last_run_at = ?
       WHERE id = 1`,
      meta.immediateCountDate,
      meta.immediateCount,
      meta.lastDigestDate,
      meta.lastRunAt,
    ),
  );
}
