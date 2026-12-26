/** Ціни для «Часто купую». */
import { isJunkItemName, listItemStats, listOftenBuyItems } from '../../db/frequency';
import { isCacheFresh, pruneOftenBuyCache, STALE_LIMIT_MS } from '../../db/oftenBuyCache';
import { hasSalePrice } from '../../util/match';
import { imagesFromCatalog, recordItemImages } from '../itemImages';
import { addRanked, loadLinks, probeCatalogs, readCache, type CatalogResults } from './catalogProbe';
import { comparable } from './merge';
import { pickBestShop, quoteOf } from './price';
import { bestHit, toAlternatives } from './rank';
import type { MatchItem, OftenBuyPrice, SaleMatch, StoreId } from './types';

/** Скільки товарів перевіряємо на акції. */
export const SALE_ITEMS = 100;

export function buildOftenBuyPriceRows(
  items: readonly MatchItem[],
  catalog: CatalogResults,
  matchByNorm: Map<string, SaleMatch> = new Map(),
): OftenBuyPrice[] {
  const out: OftenBuyPrice[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (seen.has(item.norm_name) || isJunkItemName(item.display_name)) continue;
    seen.add(item.norm_name);
    const match = matchByNorm.get(item.norm_name);

    const side = (store: StoreId) => {
      const variants = catalog[store].get(item.norm_name) ?? [];
      const hit = bestHit(variants, item.display_name);
      const listed = hit ? comparable(hit) : null;
      const fromMatch = match?.[`${store}PriceCents`] != null;
      const price = match?.[`${store}PriceCents`] ?? listed?.price ?? null;
      const old = match?.[`${store}OldPriceCents`] ?? listed?.old ?? null;
      return {
        variants,
        price,
        old,
        onSale: match?.[`${store}OnSale`] ?? (Boolean(hit?.onSale) || hasSalePrice(price, old)),
        substitute: fromMatch ? Boolean(match?.[`${store}Substitute`]) : Boolean(hit?.substitute),
        quote: hit ? quoteOf(hit.name, price, hit.byWeight, price) : null,
      };
    };
    const silpo = side('silpo');
    const atb = side('atb');

    out.push({
      normName: item.norm_name,
      silpoVariants: silpo.variants,
      atbVariants: atb.variants,
      silpoPriceCents: silpo.price,
      atbPriceCents: atb.price,
      silpoOldPriceCents: silpo.old,
      atbOldPriceCents: atb.old,
      silpoOnSale: silpo.onSale,
      atbOnSale: atb.onSale,
      bestShop: match ? match.bestShop : pickBestShop(silpo.quote, atb.quote),
      silpoSubstitute: silpo.substitute,
      atbSubstitute: atb.substitute,
      silpoAlternatives: toAlternatives(silpo.variants),
      atbAlternatives: toAlternatives(atb.variants),
    });
  }
  return out;
}

async function oftenBuyItems(limit: number) {
  return (await listOftenBuyItems(limit)).filter((i) => !isJunkItemName(i.display_name));
}

/** Миттєвий показ із кешу, без мережі. */
export async function loadCachedOftenBuyPrices(limit = 40): Promise<OftenBuyPrice[]> {
  const items = await oftenBuyItems(limit);
  if (!items.length) return [];
  const [links, cache] = await Promise.all([loadLinks(items), readCache(items)]);
  const catalog: CatalogResults = { silpo: new Map(), atb: new Map() };
  for (const item of items) {
    for (const store of ['silpo', 'atb'] as const) {
      const entry = cache.get(item.norm_name)?.[store];
      if (isCacheFresh(entry, Date.now(), STALE_LIMIT_MS)) {
        addRanked(catalog, store, item, entry!.hits, links);
      }
    }
  }
  return buildOftenBuyPriceRows(items, catalog);
}

/** Ціни «часто купую» (без логіну): свіже з кешу, решта з каталогів. */
export async function fillOftenBuyPrices(limit = 40): Promise<OftenBuyPrice[]> {
  const items = await oftenBuyItems(limit);
  if (!items.length) return [];
  const { catalog } = await probeCatalogs(items, await loadLinks(items));
  void recordItemImages(imagesFromCatalog(catalog));
  try {
    // The sale scan caches more items than «часто купую»: keep those too.
    const scanned = await listItemStats(SALE_ITEMS);
    await pruneOftenBuyCache([...items, ...scanned].map((i) => i.norm_name));
  } catch {
    // stale rows are harmless
  }
  return buildOftenBuyPriceRows(items, catalog);
}
