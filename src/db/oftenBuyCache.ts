import type { CatalogVariant } from '../sync/saleMatches';
import { getDb, type StoreId } from './database';

export type OftenBuyCacheRow = {
  norm_name: string;
  store: StoreId;
  variants: CatalogVariant[];
  isMiss: boolean;
  updatedAt: string;
};

function parseVariants(raw: string): CatalogVariant[] {
  try {
    const data = JSON.parse(raw) as unknown;
    return Array.isArray(data) ? (data as CatalogVariant[]) : [];
  } catch {
    return [];
  }
}

export async function loadOftenBuyCache(
  normNames: string[],
): Promise<Map<string, { silpo: OftenBuyCacheRow | null; atb: OftenBuyCacheRow | null }>> {
  const out = new Map<string, { silpo: OftenBuyCacheRow | null; atb: OftenBuyCacheRow | null }>();
  for (const n of normNames) out.set(n, { silpo: null, atb: null });
  if (!normNames.length) return out;

  const db = await getDb();
  const placeholders = normNames.map(() => '?').join(',');
  const rows = await db.getAllAsync<{
    norm_name: string;
    store: StoreId;
    variants_json: string;
    is_miss: number;
    updated_at: string;
  }>(
    `SELECT norm_name, store, variants_json, is_miss, updated_at
     FROM often_buy_cache
     WHERE norm_name IN (${placeholders})`,
    ...normNames,
  );

  for (const row of rows) {
    const entry = out.get(row.norm_name) ?? { silpo: null, atb: null };
    const parsed: OftenBuyCacheRow = {
      norm_name: row.norm_name,
      store: row.store,
      variants: parseVariants(row.variants_json),
      isMiss: Boolean(row.is_miss),
      updatedAt: row.updated_at,
    };
    if (row.store === 'silpo') entry.silpo = parsed;
    else entry.atb = parsed;
    out.set(row.norm_name, entry);
  }
  return out;
}

export async function upsertOftenBuyCache(input: {
  normName: string;
  store: StoreId;
  variants: CatalogVariant[];
  isMiss: boolean;
}): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO often_buy_cache (norm_name, store, variants_json, is_miss, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(norm_name, store) DO UPDATE SET
       variants_json = excluded.variants_json,
       is_miss = excluded.is_miss,
       updated_at = excluded.updated_at`,
    input.normName,
    input.store,
    JSON.stringify(input.variants),
    input.isMiss ? 1 : 0,
    new Date().toISOString(),
  );
}

export async function clearOftenBuyCacheEntry(normName: string, store?: StoreId): Promise<void> {
  const db = await getDb();
  if (store) {
    await db.runAsync(`DELETE FROM often_buy_cache WHERE norm_name = ? AND store = ?`, normName, store);
    return;
  }
  await db.runAsync(`DELETE FROM often_buy_cache WHERE norm_name = ?`, normName);
}

/** Drop cache rows for products that left the often-buy set. */
export async function pruneOftenBuyCache(keepNormNames: string[]): Promise<void> {
  const db = await getDb();
  if (!keepNormNames.length) {
    await db.execAsync(`DELETE FROM often_buy_cache`);
    return;
  }
  const placeholders = keepNormNames.map(() => '?').join(',');
  await db.runAsync(
    `DELETE FROM often_buy_cache WHERE norm_name NOT IN (${placeholders})`,
    ...keepNormNames,
  );
}
