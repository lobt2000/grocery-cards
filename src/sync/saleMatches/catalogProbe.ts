/** Пошук товарів у вітринах обох мереж (без логіну) + застосування product_links. */
import { lookupAtbVariants } from '../../atb/catalog';
import { getProductLinks } from '../../db/productLinks';
import { lookupSilpoVariantsBatch } from '../../silpo/catalog';
import { shouldLookupStore } from '../../util/storeBrands';
import { buildLinkIndex, type LinkIndex } from './links';
import { rankHits } from './rank';
import type { CatalogHit, MatchItem, StoreId } from './types';

export type CatalogResults = Record<StoreId, Map<string, CatalogHit[]>>;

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

/** Ключ мап — `norm_name`. */
export async function probeCatalogs(
  items: readonly MatchItem[],
  links: LinkIndex,
): Promise<CatalogResults> {
  const out: CatalogResults = { silpo: new Map(), atb: new Map() };
  const wanted = (store: StoreId) => items.filter((i) => shouldLookupStore(i.display_name, store));
  const keep = (store: StoreId, item: MatchItem, hits: Omit<CatalogHit, 'store'>[]) => {
    const ranked = rankHits(item, hits.map((h) => ({ ...h, store })), links);
    if (ranked.length) out[store].set(item.norm_name, ranked);
  };

  const silpoItems = wanted('silpo');
  const silpo = async () => {
    if (!silpoItems.length) return;
    const byQuery = await lookupSilpoVariantsBatch(silpoItems.map((i) => i.display_name), 6);
    for (const item of silpoItems) keep('silpo', item, byQuery.get(item.display_name.trim()) ?? []);
  };
  const atb = () =>
    forEachWithLimit(wanted('atb'), 3, async (item) => {
      keep('atb', item, await lookupAtbVariants(item.display_name, 6));
    });

  await Promise.all([silpo(), atb()]);
  return out;
}
