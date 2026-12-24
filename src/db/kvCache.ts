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

export function writeKv(db: SQLiteDatabase, key: string, value: unknown, now: Date): Promise<void> {
  return writeKvMany(db, [[key, value]], now);
}

/** 3 parameters a row; stays under SQLite's 999 bound parameters. */
const WRITE_CHUNK = 300;

/** Many rows in one statement per chunk (one transaction each, not one per row). */
export async function writeKvMany(
  db: SQLiteDatabase,
  entries: readonly (readonly [string, unknown])[],
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  for (let i = 0; i < entries.length; i += WRITE_CHUNK) {
    const chunk = entries.slice(i, i + WRITE_CHUNK);
    await db.runAsync(
      `INSERT OR REPLACE INTO kv_cache (key, json, updated_at) VALUES ${chunk.map(() => '(?, ?, ?)').join(',')}`,
      ...chunk.flatMap(([key, value]) => [key, JSON.stringify(value), at]),
    );
  }
}

/** Deletes rows whose key starts with `prefix` and that were written before `before`. */
export async function pruneKv(db: SQLiteDatabase, prefix: string, before: Date): Promise<void> {
  await db.runAsync(
    'DELETE FROM kv_cache WHERE substr(key, 1, ?) = ? AND updated_at < ?',
    prefix.length,
    prefix,
    before.toISOString(),
  );
}
