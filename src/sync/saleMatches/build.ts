import {
  isJunkItemName,
  listItemStats,
  listOftenBuyItems,
  rebuildItemStats,
} from '../../db/frequency';
import { imagesFromCatalog, recordItemImages } from '../itemImages';
import { itemsToProbe, loadLinks, probeCatalogs } from './catalogProbe';
import { buildSaleRow } from './merge';
import { buildOfferIndex, matchOffers } from './offerMatch';
import { fetchOffers } from './offers';
import { buildOftenBuyPriceRows, SALE_ITEMS } from './oftenBuy';
import { bestHit } from './rank';
import { saveSaleMatches } from './saved';
import type { OftenBuyPrice, SaleMatch, StoreId } from './types';

/**
 * 1) Rebuild frequency
 * 2) Match offers by product_key/lagerId/barcode first, gated name similarity second
 * 3) Keep On-sale rows only when a shop has real sale evidence
 * 4) Sales and prices of both shops come from their catalogs; also price Often buy
 */
export async function buildSaleMatches(): Promise<{
  matches: SaleMatch[];
  oftenBuyPrices: OftenBuyPrice[];
  /** Stores whose catalog could not be reached this run (sales unknown, not ended). */
  failedStores: StoreId[];
}> {
  await rebuildItemStats();
  const items = await listItemStats(SALE_ITEMS);
  const often = (await listOftenBuyItems(40)).filter((i) => !isJunkItemName(i.display_name));
  const links = await loadLinks([...items, ...often]);
  const index = buildOfferIndex(await fetchOffers());

  const candidates = items
    .filter((item) => item.receipt_count >= 1 && !isJunkItemName(item.display_name))
    .map((item) => ({ item, offers: matchOffers(item, index, links) }));

  // Every candidate is looked up (no auth, cached between runs): no store has a usable sale feed.
  const { catalog, failedStores } = await probeCatalogs(itemsToProbe(items, often), links);

  const matchByNorm = new Map<string, SaleMatch>();
  for (const { item, offers: found } of candidates) {
    const silpo = catalog.silpo.get(item.norm_name) ?? [];
    const atb = catalog.atb.get(item.norm_name) ?? [];
    const row = buildSaleRow(
      item,
      found,
      { silpo: bestHit(silpo, item.display_name), atb: bestHit(atb, item.display_name) },
      { silpo, atb },
    );
    if (row) matchByNorm.set(item.norm_name, row);
  }
  const matches = [...matchByNorm.values()].sort(
    (a, b) => b.score - a.score || b.receiptCount - a.receiptCount,
  );

  void recordItemImages(imagesFromCatalog(catalog, matches));

  const oftenBuyPrices = buildOftenBuyPriceRows(often, catalog, matchByNorm);
  // Only a complete run replaces the saved list: a store that failed would be missing from it.
  if (failedStores.length === 0) await saveSaleMatches(matches, new Date());

  return { matches, oftenBuyPrices, failedStores };
}
