/** Ціни для «Часто купую». */
import { isJunkItemName, listItemStats } from '../../db/frequency';
import { hasSalePrice } from '../../util/match';
import { loadLinks, probeCatalogs, type CatalogResults } from './catalogProbe';
import { comparable } from './merge';
import { pickBestShop, quoteOf } from './price';
import { bestHit } from './rank';
import type { MatchItem, OftenBuyPrice, SaleMatch, StoreId } from './types';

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
      const hit = bestHit(variants);
      const listed = hit ? comparable(hit) : null;
      const price = match?.[`${store}PriceCents`] ?? listed?.price ?? null;
      const old = match?.[`${store}OldPriceCents`] ?? listed?.old ?? null;
      return {
        variants,
        price,
        old,
        onSale: match?.[`${store}OnSale`] ?? (Boolean(hit?.onSale) || hasSalePrice(price, old)),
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
    });
  }
  return out;
}

/** Швидке підвантаження цін для «Часто купую» (без логіну). */
export async function fillOftenBuyPrices(limit = 20): Promise<OftenBuyPrice[]> {
  const items = (await listItemStats(limit + 10))
    .filter((i) => !isJunkItemName(i.display_name))
    .slice(0, limit);
  if (!items.length) return [];
  const catalog = await probeCatalogs(items, await loadLinks(items));
  return buildOftenBuyPriceRows(items, catalog);
}
