/**
 * Generic JSON cache rows (`kv_cache`): the last sale list, the ATB promo index, Silpo promo
 * details. Each query takes the db so tests can pass a node:sqlite adapter.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

export type KvEntry = { value: unknown; updatedAt: string };

type Row = { key: string; json: string; updated_at: string };

function parse(row: Row | null | undefined): KvEntry | null {
  if (!row) return null;
  try {
    return { value: JSON.parse(row.json) as unknown, updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export async function readKv(db: SQLiteDatabase, key: string): Promise<KvEntry | null> {
  return parse(
    await db.getFirstAsync<Row>('SELECT key, json, updated_at FROM kv_cache WHERE key = ?', key),
  );
}

const CHUNK = 500;

export async function readKvMany(db: SQLiteDatabase, keys: string[]): Promise<Map<string, KvEntry>> {
  const out = new Map<string, KvEntry>();
  for (let i = 0; i < keys.length; i += CHUNK) {
    const chunk = keys.slice(i, i + CHUNK);
    const rows = await db.getAllAsync<Row>(
      `SELECT key, json, updated_at FROM kv_cache WHERE key IN (${chunk.map(() => '?').join(',')})`,
      ...chunk,
    );
    for (const row of rows) {
      const entry = parse(row);
      if (entry) out.set(row.key, entry);
    }
  }
  return out;
}

export async function writeKv(db: SQLiteDatabase, key: string, value: unknown, now: Date): Promise<void> {
  await db.runAsync(
    'INSERT OR REPLACE INTO kv_cache (key, json, updated_at) VALUES (?, ?, ?)',
    key,
    JSON.stringify(value),
    now.toISOString(),
  );
}
