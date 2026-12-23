/** Пошук товарів у вітринах обох мереж (без логіну) через кеш + застосування product_links. */
import { lookupAtbVariants } from '../../atb/catalog';
import {
  isCacheFresh,
  loadOftenBuyCache,
  saveOftenBuyCache,
  STALE_LIMIT_MS,
  type CachedHit,
  type CacheMap,
} from '../../db/oftenBuyCache';
import { getProductLinks } from '../../db/productLinks';
import { lookupSilpoVariantsBatch, silpoLookupKey } from '../../silpo/catalog';
import { lookupQueryForStore } from '../../util/storeBrands';
import { buildLinkIndex, type LinkIndex } from './links';
import { rankHits } from './rank';
import type { CatalogHit, MatchItem, StoreId } from './types';

export type CatalogResults = Record<StoreId, Map<string, CatalogHit[]>>;

const LIMIT = 6;

export async function loadLinks(items: readonly MatchItem[]): Promise<LinkIndex> {
  try {
    return buildLinkIndex(await getProductLinks(items.map((i) => i.norm_name)));
  } catch {
    return buildLinkIndex([]);
  }
}

async function forEachWithLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      if (item === undefined) return;
      try {
        await fn(item);
      } catch {
        // skip
      }
    }
  });
  await Promise.all(workers);
}

/** Cache is an optimisation: a broken read must not break pricing. */
export async function readCache(items: readonly MatchItem[]): Promise<CacheMap> {
  try {
    return await loadOftenBuyCache(items.map((i) => i.norm_name));
  } catch {
    return new Map();
  }
}

export function addRanked(
  out: CatalogResults,
  store: StoreId,
  item: MatchItem,
  hits: readonly CachedHit[],
  links: LinkIndex,
) {
  const ranked = rankHits(item, hits.map((h) => ({ ...h, store })), links);
  if (ranked.length) out[store].set(item.norm_name, ranked);
}

/**
 * Ключ мап — `norm_name`. Мережа лише для відсутніх або застарілих записів кешу;
 * якщо запит не вдався, показуємо застарілий запис.
 */
export async function probeCatalogs(
  items: readonly MatchItem[],
  links: LinkIndex,
): Promise<CatalogResults> {
  const out: CatalogResults = { silpo: new Map(), atb: new Map() };
  const cache = await readCache(items);
  const fetched: Parameters<typeof saveOftenBuyCache>[0] = [];

  const query = (store: StoreId, item: MatchItem) =>
    lookupQueryForStore(item.display_name, store).query;

  const stale = (store: StoreId) =>
    items.filter((item) => {
      const entry = cache.get(item.norm_name)?.[store];
      if (!isCacheFresh(entry)) return true;
      addRanked(out, store, item, entry!.hits, links);
      return false;
    });

  const keep = (store: StoreId, item: MatchItem, hits: CachedHit[] | undefined) => {
    if (hits) {
      fetched.push({ normName: item.norm_name, store, hits });
      addRanked(out, store, item, hits, links);
      return;
    }
    const old = cache.get(item.norm_name)?.[store];
    if (isCacheFresh(old, Date.now(), STALE_LIMIT_MS)) addRanked(out, store, item, old!.hits, links);
  };

  const silpo = async () => {
    const need = stale('silpo');
    if (!need.length) return;
    // Штрихкод з чека АТБ = той самий товар у Сільпо
    const lookups = need.map((i) => ({ query: query('silpo', i), barcode: i.product_key }));
    const byKey = await lookupSilpoVariantsBatch(lookups, LIMIT);
    need.forEach((item, i) => keep('silpo', item, byKey.get(silpoLookupKey(lookups[i]))));
  };
  const atb = () =>
    forEachWithLimit(stale('atb'), 3, async (item) => {
      let hits: CachedHit[] | undefined;
      try {
        hits = await lookupAtbVariants(query('atb', item), LIMIT);
      } catch {
        hits = undefined;
      }
      keep('atb', item, hits);
    });

  await Promise.all([silpo(), atb()]);
  try {
    await saveOftenBuyCache(fetched);
  } catch {
    // next run simply fetches again
  }
  return out;
}
