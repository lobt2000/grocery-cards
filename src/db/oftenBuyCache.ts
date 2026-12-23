/**
 * Кеш відповідей каталогів для «часто купую»: (norm_name, store) → сирі хіти.
 * Ранжування, вердикти користувача й перевірка цін рахуються при читанні, тому
 * новий вердикт не потребує скидання кешу.
 */
import type { CatalogHit } from '../sync/saleMatches/types';
import { getDb, withWriteTransaction, type StoreId } from './database';

/** Shelf prices and promos change at most daily; a few hours keeps them current enough. */
export const HIT_TTL_MS = 6 * 60 * 60_000;
/** «Не знайдено» змінюється ще рідше: нема сенсу перепитувати щоразу. */
export const MISS_TTL_MS = 24 * 60 * 60_000;
/** Older entries are not shown even when the network is down. */
export const STALE_LIMIT_MS = 7 * 24 * 60 * 60_000;

export type CachedHit = Omit<CatalogHit, 'store'>;

export type CacheEntry = { hits: CachedHit[]; isMiss: boolean; updatedAt: string };

export type CacheMap = Map<string, Partial<Record<StoreId, CacheEntry>>>;

export function isCacheFresh(
  entry: Pick<CacheEntry, 'isMiss' | 'updatedAt'> | undefined,
  now = Date.now(),
  ttlMs = entry?.isMiss ? MISS_TTL_MS : HIT_TTL_MS,
): boolean {
  if (!entry) return false;
  const age = now - Date.parse(entry.updatedAt);
  // A timestamp from the future (clock change) or garbage is stale
  return age >= 0 && age < ttlMs;
}

function parseHits(raw: string): CachedHit[] {
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    // Defensive: tolerate rows of another shape (e.g. written by an older build).
    return data
      .filter((h): h is CachedHit => !!h && typeof h === 'object' && typeof h.name === 'string')
      .map((h) => ({ ...h, productKeys: Array.isArray(h.productKeys) ? h.productKeys : [] }));
  } catch {
    return [];
  }
}

const CHUNK = 500;

export async function loadOftenBuyCache(normNames: string[]): Promise<CacheMap> {
  const out: CacheMap = new Map();
  if (!normNames.length) return out;
  const db = await getDb();
  for (let i = 0; i < normNames.length; i += CHUNK) {
    const chunk = normNames.slice(i, i + CHUNK);
    const rows = await db.getAllAsync<{
      norm_name: string;
      store: StoreId;
      variants_json: string;
      is_miss: number;
      updated_at: string;
    }>(
      `SELECT norm_name, store, variants_json, is_miss, updated_at
       FROM often_buy_cache WHERE norm_name IN (${chunk.map(() => '?').join(',')})`,
      ...chunk,
    );
    for (const row of rows) {
      const entry = out.get(row.norm_name) ?? {};
      entry[row.store] = {
        hits: parseHits(row.variants_json),
        isMiss: Boolean(row.is_miss),
        updatedAt: row.updated_at,
      };
      out.set(row.norm_name, entry);
    }
  }
  return out;
}

export async function saveOftenBuyCache(
  rows: { normName: string; store: StoreId; hits: CachedHit[] }[],
): Promise<void> {
  if (!rows.length) return;
  const updatedAt = new Date().toISOString();
  await withWriteTransaction(async (txn) => {
    for (const row of rows) {
      await txn.runAsync(
        `INSERT OR REPLACE INTO often_buy_cache (norm_name, store, variants_json, is_miss, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        row.normName,
        row.store,
        JSON.stringify(row.hits),
        row.hits.length ? 0 : 1,
        updatedAt,
      );
    }
  });
}

/** Forget one item so the next pricing run asks the catalogs again. */
export async function invalidateOftenBuyCache(normName: string, store?: StoreId): Promise<void> {
  await withWriteTransaction(async (txn) => {
    if (store) {
      await txn.runAsync(
        'DELETE FROM often_buy_cache WHERE norm_name = ? AND store = ?',
        normName,
        store,
      );
    } else {
      await txn.runAsync('DELETE FROM often_buy_cache WHERE norm_name = ?', normName);
    }
  });
}

/** Drop rows of products that left the often-buy set. */
export async function pruneOftenBuyCache(keepNormNames: string[]): Promise<void> {
  if (!keepNormNames.length) return;
  await withWriteTransaction(async (txn) => {
    await txn.runAsync(
      `DELETE FROM often_buy_cache WHERE norm_name NOT IN (${keepNormNames.map(() => '?').join(',')})`,
      ...keepNormNames,
    );
  });
}
