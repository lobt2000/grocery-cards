import { isJunkItemName, listItemStats, rebuildItemStats } from '../../db/frequency';
import { loadLinks, probeCatalogs } from './catalogProbe';
import { buildSaleRow } from './merge';
import { buildOfferIndex, matchOffers } from './offerMatch';
import { fetchOffers } from './offers';
import { buildOftenBuyPriceRows } from './oftenBuy';
import { bestHit } from './rank';
import type { OftenBuyPrice, SaleMatch, StoreId } from './types';

/**
 * 1) Rebuild frequency
 * 2) Match offers by product_key/lagerId/barcode first, gated name similarity second
 * 3) Keep On-sale rows only when a shop has real sale evidence
 * 4) Fill the other shop’s current price via catalog; also price Often buy
 */
export async function buildSaleMatches(): Promise<{
  matches: SaleMatch[];
  oftenBuyPrices: OftenBuyPrice[];
  statsCount: number;
  offerCount: number;
  /** Stores whose offers could not be fetched this run (sales unknown, not ended). */
  failedStores: StoreId[];
  note: string;
}> {
  const statsCount = await rebuildItemStats();
  const items = await listItemStats(100);
  const links = await loadLinks(items);
  const { offers, notes, failedStores } = await fetchOffers();
  const index = buildOfferIndex(offers);

  const candidates = items
    .filter((item) => item.receipt_count >= 1 && !isJunkItemName(item.display_name))
    .map((item) => ({ item, offers: matchOffers(item, index, links) }));

  // Catalog lookups: sale candidates + top often-buy (ATB search needs no auth).
  const probe = new Map(
    [
      ...candidates.filter((c) => c.offers.silpo || c.offers.atb).slice(0, 12).map((c) => c.item),
      ...items.slice(0, 40).filter((i) => !isJunkItemName(i.display_name)),
    ].map((item) => [item.norm_name, item]),
  );
  const catalog = await probeCatalogs([...probe.values()].slice(0, 40), links);

  const matchByNorm = new Map<string, SaleMatch>();
  for (const { item, offers: found } of candidates) {
    const row = buildSaleRow(item, found, {
      silpo: bestHit(catalog.silpo.get(item.norm_name) ?? []),
      atb: bestHit(catalog.atb.get(item.norm_name) ?? []),
    });
    if (row) matchByNorm.set(item.norm_name, row);
  }
  const matches = [...matchByNorm.values()].sort(
    (a, b) => b.score - a.score || b.receiptCount - a.receiptCount,
  );

  const oftenBuyPrices = buildOftenBuyPriceRows(items.slice(0, 40), catalog, matchByNorm);

  const idMatches = matches.filter((m) => m.matchBy === 'id').length;
  const oftenWithPrice = oftenBuyPrices.filter(
    (p) => p.silpoVariants.length > 0 || p.atbVariants.length > 0,
  ).length;
  notes.push(`id-matches ${idMatches}`);
  notes.push(`акції ${matches.length}`);
  notes.push(`часто-ціни ${oftenWithPrice}/${oftenBuyPrices.length}`);
  notes.push(
    `ціни сільпо=${matches.filter((m) => m.silpoPriceCents != null).length} атб=${matches.filter((m) => m.atbPriceCents != null).length}`,
  );

  return {
    matches,
    oftenBuyPrices,
    statsCount,
    offerCount: offers.length,
    failedStores,
    note: `${notes.join(' · ')} · stats ${statsCount} · matches ${matches.length}`,
  };
}
