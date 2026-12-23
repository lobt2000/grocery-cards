import { lookupAtbVariants, type AtbCatalogHit } from '../atb/catalog';
import { fetchAtbProposals } from '../atb/proposals';
import { getAtbBearer } from '../atb/auth';
import { isJunkItemName, listItemStats, listOftenBuyItems, type ItemStat } from '../db/frequency';
import {
  loadOftenBuyCache,
  pruneOftenBuyCache,
  upsertOftenBuyCache,
} from '../db/oftenBuyCache';
import {
  fetchSilpoPromotionProducts,
  lookupSilpoVariantsBatch,
  type SilpoCatalogHit,
} from '../silpo/catalog';
import { fetchSilpoProposals } from '../silpo/proposals';
import { secrets } from '../storage/secrets';
import {
  collectProductKeys,
  extractPriceCents,
  hasSalePrice,
  isPlausibleShelfPriceCents,
  scoreOfferMatch,
} from '../util/match';
import {
  exclusiveStoreForName,
  lookupQueryForStore,
  shouldLookupStore,
} from '../util/storeBrands';

/** Один варіант з каталогу (упаковка / бренд / вагове). */
export type CatalogVariant = {
  store: 'silpo' | 'atb';
  name: string;
  brand: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  onSale: boolean;
  imageUrl: string | null;
  unitLabel: string;
  /** Порівняльна ціна: завжди ₴/кг для вагового (після ×10 з 100 г). */
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
  byWeight: boolean;
  pricedPer100g: boolean;
  shelfPer100gCents: number | null;
};

export type SaleMatch = {
  itemName: string;
  productKey: string | null;
  buyCount: number;
  receiptCount: number;
  lastPriceCents: number | null;
  matchBy: 'id' | 'name' | 'catalog' | 'substitute';
  silpoOffer: string | null;
  atbOffer: string | null;
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOldPriceCents: number | null;
  atbOldPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
  bestShop: 'silpo' | 'atb' | null;
  score: number;
  silpoImageUrl: string | null;
  atbImageUrl: string | null;
  /** Вагове порівняння вже в ₴/кг. */
  silpoUnitLabel: string | null;
  atbUnitLabel: string | null;
  /** Cross-brand analog (private-label missing in the other chain). */
  silpoSubstitute: boolean;
  atbSubstitute: boolean;
  silpoAlternatives: CatalogVariant[];
  atbAlternatives: CatalogVariant[];
};

export type OftenBuyPrice = {
  normName: string;
  silpoVariants: CatalogVariant[];
  atbVariants: CatalogVariant[];
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOldPriceCents: number | null;
  atbOldPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
};

type Offer = {
  store: 'silpo' | 'atb';
  title: string;
  detail?: string;
  productKeys: string[];
  priceCents: number | null;
  oldPriceCents: number | null;
};

type CatalogHit = {
  name: string;
  brand?: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  productKeys: string[];
  onSale: boolean;
  imageUrl?: string | null;
  unitLabel?: string;
  pricePerKgCents?: number | null;
  oldPricePerKgCents?: number | null;
  byWeight?: boolean;
  pricedPer100g?: boolean;
  shelfPer100gCents?: number | null;
};

function silpoToVariant(h: SilpoCatalogHit): CatalogVariant {
  return {
    store: 'silpo',
    name: h.name,
    brand: h.brand,
    priceCents: h.priceCents,
    oldPriceCents: h.oldPriceCents,
    onSale: h.onSale,
    imageUrl: h.imageUrl,
    unitLabel: h.unitLabel,
    pricePerKgCents: h.pricePerKgCents,
    oldPricePerKgCents: h.oldPricePerKgCents,
    byWeight: h.byWeight,
    pricedPer100g: h.pricedPer100g,
    shelfPer100gCents: h.shelfPer100gCents,
  };
}

function atbToVariant(h: AtbCatalogHit): CatalogVariant {
  return {
    store: 'atb',
    name: h.name,
    brand: h.brand,
    priceCents: h.priceCents,
    oldPriceCents: h.oldPriceCents,
    onSale: h.onSale,
    imageUrl: h.imageUrl,
    unitLabel: h.unitLabel,
    pricePerKgCents: h.pricePerKgCents,
    oldPricePerKgCents: h.oldPricePerKgCents,
    byWeight: h.byWeight,
    pricedPer100g: h.pricedPer100g,
    shelfPer100gCents: h.shelfPer100gCents,
  };
}

function comparableHitPrice(h: {
  priceCents: number | null;
  pricePerKgCents?: number | null;
  byWeight?: boolean;
}): number | null {
  if (h.byWeight && h.pricePerKgCents != null) return h.pricePerKgCents;
  return h.priceCents;
}

function hitPassesSanity(
  h: CatalogHit,
  lastPriceCents?: number | null,
): boolean {
  const price = comparableHitPrice(h);
  return isPlausibleShelfPriceCents(price, {
    lastPriceCents,
    byWeight: Boolean(h.byWeight),
  });
}

function bestHit(
  hits: CatalogHit[],
  lastPriceCents?: number | null,
): CatalogHit | undefined {
  if (!hits.length) return undefined;
  const sane = hits.filter((h) => hitPassesSanity(h, lastPriceCents));
  const poolSource = sane.length ? sane : [];
  const priced = poolSource.filter((h) => comparableHitPrice(h) != null);
  const onSale = priced.filter((h) => h.onSale);
  const pool = onSale.length ? onSale : priced;
  if (!pool.length) return undefined;
  return [...pool].sort(
    (a, b) => (comparableHitPrice(a) ?? 0) - (comparableHitPrice(b) ?? 0),
  )[0];
}

type Best = {
  offer: Offer;
  score: number;
  by: 'id' | 'name';
};

function moneyLabel(cents: number | null): string | null {
  if (cents == null) return null;
  return `${(cents / 100).toFixed(2)} ₴`;
}

function offerLooksOnSale(o: Offer | null | undefined): boolean {
  if (!o) return false;
  return hasSalePrice(o.priceCents, o.oldPriceCents);
}

function pickBestShop(
  silpoPrice: number | null,
  atbPrice: number | null,
): 'silpo' | 'atb' | null {
  if (silpoPrice != null && atbPrice != null) {
    if (silpoPrice < atbPrice) return 'silpo';
    if (atbPrice < silpoPrice) return 'atb';
    return 'silpo';
  }
  if (silpoPrice != null) return 'silpo';
  if (atbPrice != null) return 'atb';
  return null;
}

async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R | null>,
): Promise<Map<T, R>> {
  const out = new Map<T, R>();
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      if (item === undefined) return;
      try {
        const value = await fn(item);
        if (value != null) out.set(item, value);
      } catch {
        // skip
      }
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * 1) Rebuild frequency
 * 2) Match offers by product_key/lagerId/barcode first, balanced name second
 * 3) Keep On-sale rows only when a shop has real sale evidence
 * 4) Fill the other shop’s current price via catalog; also price Often buy
 */
export async function buildSaleMatches(): Promise<{
  matches: SaleMatch[];
  oftenBuyPrices: OftenBuyPrice[];
  statsCount: number;
  offerCount: number;
  note: string;
}> {
  const { rebuildItemStats } = await import('../db/frequency');
  const statsCount = await rebuildItemStats();
  const items = await listItemStats(100);
  const notes: string[] = [];
  const offers: Offer[] = [];

  if (await secrets.getSilpoAccessToken()) {
    try {
      const promos = await fetchSilpoProposals();
      for (const o of promos) {
        offers.push({
          store: 'silpo',
          title: o.title,
          detail: o.detail,
          productKeys: collectProductKeys(o.raw),
          priceCents: extractPriceCents(o.raw),
          oldPriceCents: null,
        });
      }
      notes.push(`Silpo personal ${promos.length}`);
    } catch (e) {
      notes.push(`Silpo personal: ${e instanceof Error ? e.message : String(e)}`);
    }

    try {
      const promoProducts = await fetchSilpoPromotionProducts(100);
      for (const p of promoProducts) {
        offers.push({
          store: 'silpo',
          title: p.name,
          productKeys: p.productKeys,
          priceCents: p.priceCents,
          oldPriceCents: p.oldPriceCents,
        });
      }
      notes.push(`Silpo promo products ${promoProducts.length}`);
    } catch (e) {
      notes.push(`Silpo promotions: ${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    notes.push('Silpo: not logged in');
  }

  if (await getAtbBearer()) {
    try {
      const atb = await fetchAtbProposals();
      for (const o of atb) {
        offers.push({
          store: 'atb',
          title: o.title,
          detail: o.detail,
          productKeys: collectProductKeys(o.raw),
          priceCents: extractPriceCents(o.raw),
          oldPriceCents: null,
        });
      }
      notes.push(`ATB actions ${atb.length}`);
    } catch (e) {
      notes.push(`ATB: ${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    notes.push('ATB: not logged in');
  }

  type Provisional = {
    item: ItemStat;
    silpo: Best | null;
    atb: Best | null;
  };

  const provisional: Provisional[] = [];

  for (const item of items) {
    if (item.receipt_count < 1) continue;
    if (isJunkItemName(item.display_name)) continue;
    let bestSilpo: Best | null = null;
    let bestAtb: Best | null = null;

    const itemExclusive = exclusiveStoreForName(item.display_name);
    for (const offer of offers) {
      // Never attach Silpo private-label items to ATB offers (and vice versa)
      if (itemExclusive === 'silpo' && offer.store === 'atb') continue;
      if (itemExclusive === 'atb' && offer.store === 'silpo') continue;
      const offerExclusive = exclusiveStoreForName(offer.title);
      if (offerExclusive && offerExclusive !== offer.store) continue;
      if (offerExclusive && itemExclusive && offerExclusive !== itemExclusive) continue;

      const score = scoreOfferMatch(item, offer);
      if (score <= 0) continue;
      const by: 'id' | 'name' = score >= 1000 ? 'id' : 'name';
      if (offer.store === 'silpo') {
        if (!bestSilpo || score > bestSilpo.score) bestSilpo = { offer, score, by };
      } else if (!bestAtb || score > bestAtb.score) {
        bestAtb = { offer, score, by };
      }
    }

    if (bestSilpo || bestAtb) {
      provisional.push({ item, silpo: bestSilpo, atb: bestAtb });
    }
  }

  // Catalog lookups: sale candidates + top often-buy (ATB search needs no auth).
  const probeByNorm = new Map<string, ItemStat>();
  const addProbe = (item: ItemStat) => {
    if (isJunkItemName(item.display_name)) return;
    if (!probeByNorm.has(item.norm_name)) probeByNorm.set(item.norm_name, item);
  };

  for (const c of provisional.slice(0, 12)) {
    addProbe(c.item);
  }
  for (const item of items.slice(0, 40)) {
    addProbe(item);
  }

  const uniqueProbe = Array.from(probeByNorm.values()).slice(0, 40);

  const silpoProbe = uniqueProbe.filter((item) =>
    shouldLookupStore(item.display_name, 'silpo', {
      silpo: item.silpo_count,
      atb: item.atb_count,
    }),
  );
  const atbProbe = uniqueProbe.filter((item) =>
    shouldLookupStore(item.display_name, 'atb', {
      silpo: item.silpo_count,
      atb: item.atb_count,
    }),
  );

  const silpoLookupMeta = new Map<ItemStat, { query: string; substitute: boolean }>();
  const atbLookupMeta = new Map<ItemStat, { query: string; substitute: boolean }>();
  for (const item of silpoProbe) {
    silpoLookupMeta.set(item, lookupQueryForStore(item.display_name, 'silpo'));
  }
  for (const item of atbProbe) {
    atbLookupMeta.set(item, lookupQueryForStore(item.display_name, 'atb'));
  }

  // Сільпо вітрина (sf-ecom) — без логіну, як АТБ multisearch
  const silpoVariantMap = new Map<ItemStat, SilpoCatalogHit[]>();
  if (silpoProbe.length) {
    const byQuery = await lookupSilpoVariantsBatch(
      silpoProbe.map((i) => silpoLookupMeta.get(i)!.query),
      6,
    );
    for (const item of silpoProbe) {
      const q = silpoLookupMeta.get(item)!.query;
      const hits = byQuery.get(q.trim()) ?? byQuery.get(q) ?? [];
      if (hits.length) silpoVariantMap.set(item, hits);
    }
  }
  const atbVariantMap: Map<ItemStat, AtbCatalogHit[]> = await mapWithLimit(
    atbProbe,
    3,
    async (item) => {
      const q = atbLookupMeta.get(item)!.query;
      const hits = await lookupAtbVariants(q, 6);
      return hits.length ? hits : null;
    },
  );

  const silpoPrices = new Map<ItemStat, CatalogHit>();
  for (const [item, hits] of silpoVariantMap) {
    const best = bestHit(hits, item.last_price_cents);
    if (best) silpoPrices.set(item, best);
  }
  const atbPrices = new Map<ItemStat, CatalogHit>();
  for (const [item, hits] of atbVariantMap) {
    const best = bestHit(hits, item.last_price_cents);
    if (best) atbPrices.set(item, best);
  }

  const catalogByNorm = new Map<
    string,
    { item: ItemStat; silpo?: CatalogHit; atb?: CatalogHit }
  >();
  for (const item of uniqueProbe) {
    catalogByNorm.set(item.norm_name, {
      item,
      silpo: silpoPrices.get(item),
      atb: atbPrices.get(item),
    });
  }

  // Catalog-only on-sale hits for often-bought with no offer match yet
  const provisionalNorms = new Set(provisional.map((c) => c.item.norm_name));
  for (const item of uniqueProbe) {
    if (provisionalNorms.has(item.norm_name)) continue;
    const silpoHit = silpoPrices.get(item);
    const atbHit = atbPrices.get(item);
    const silpoSale = silpoHit?.onSale ? silpoHit : null;
    const atbSale = atbHit?.onSale ? atbHit : null;
    if (!silpoSale && !atbSale) continue;
    provisional.push({
      item,
      silpo: silpoSale
        ? {
            offer: {
              store: 'silpo',
              title: silpoSale.name,
              productKeys: silpoSale.productKeys,
              priceCents:
                silpoSale.byWeight && silpoSale.pricePerKgCents != null
                  ? silpoSale.pricePerKgCents
                  : silpoSale.priceCents,
              oldPriceCents:
                silpoSale.byWeight && silpoSale.oldPricePerKgCents != null
                  ? silpoSale.oldPricePerKgCents
                  : silpoSale.oldPriceCents,
            },
            score: 80 + item.receipt_count,
            by: 'name',
          }
        : null,
      atb: atbSale
        ? {
            offer: {
              store: 'atb',
              title: atbSale.name,
              productKeys: atbSale.productKeys,
              priceCents:
                atbSale.byWeight && atbSale.pricePerKgCents != null
                  ? atbSale.pricePerKgCents
                  : atbSale.priceCents,
              oldPriceCents:
                atbSale.byWeight && atbSale.oldPricePerKgCents != null
                  ? atbSale.oldPricePerKgCents
                  : atbSale.oldPriceCents,
            },
            score: 80 + item.receipt_count,
            by: 'name',
          }
        : null,
    });
  }

  const matches: SaleMatch[] = [];
  const matchByNorm = new Map<string, SaleMatch>();

  for (const { item, silpo, atb } of provisional) {
    const silpoCatalog = silpoPrices.get(item) ?? catalogByNorm.get(item.norm_name)?.silpo;
    const atbCatalog = atbPrices.get(item) ?? catalogByNorm.get(item.norm_name)?.atb;

    let silpoPrice = silpo?.offer.priceCents ?? null;
    let silpoOld = silpo?.offer.oldPriceCents ?? null;
    let atbPrice = atb?.offer.priceCents ?? null;
    let atbOld = atb?.offer.oldPriceCents ?? null;
    let matchBy: SaleMatch['matchBy'] = silpo?.by === 'id' || atb?.by === 'id' ? 'id' : 'name';
    const silpoSub = Boolean(silpoLookupMeta.get(item)?.substitute);
    const atbSub = Boolean(atbLookupMeta.get(item)?.substitute);

    if (
      silpoPrice != null &&
      !isPlausibleShelfPriceCents(silpoPrice, { lastPriceCents: item.last_price_cents })
    ) {
      silpoPrice = null;
      silpoOld = null;
    }
    if (
      atbPrice != null &&
      !isPlausibleShelfPriceCents(atbPrice, { lastPriceCents: item.last_price_cents })
    ) {
      atbPrice = null;
      atbOld = null;
    }

    // Prefer catalog when offer has no price, or to fill the other shop.
    // Для вагового беремо вже нормалізовану ₴/кг (не displayPrice/100г).
    if (silpoCatalog) {
      const catalogSilpo =
        silpoCatalog.byWeight && silpoCatalog.pricePerKgCents != null
          ? silpoCatalog.pricePerKgCents
          : silpoCatalog.priceCents;
      const catalogSilpoOld =
        silpoCatalog.byWeight && silpoCatalog.oldPricePerKgCents != null
          ? silpoCatalog.oldPricePerKgCents
          : silpoCatalog.oldPriceCents;
      if (silpoPrice == null && catalogSilpo != null) {
        silpoPrice = catalogSilpo;
        silpoOld = catalogSilpoOld ?? null;
        if (!silpo) matchBy = silpoSub ? 'substitute' : 'catalog';
      } else if (silpoCatalog.byWeight && silpoCatalog.pricePerKgCents != null) {
        // Офер міг прийти з displayPrice (₴/100 г) — замінюємо каталожною ₴/кг
        silpoPrice = silpoCatalog.pricePerKgCents;
        silpoOld = catalogSilpoOld ?? silpoOld;
      }
    }
    if (atbCatalog) {
      const catalogAtb =
        atbCatalog.byWeight && atbCatalog.pricePerKgCents != null
          ? atbCatalog.pricePerKgCents
          : atbCatalog.priceCents;
      const catalogAtbOld =
        atbCatalog.byWeight && atbCatalog.oldPricePerKgCents != null
          ? atbCatalog.oldPricePerKgCents
          : atbCatalog.oldPriceCents;
      if (atbPrice == null && catalogAtb != null) {
        atbPrice = catalogAtb;
        atbOld = catalogAtbOld ?? null;
        if (!atb) matchBy = atbSub ? 'substitute' : 'catalog';
      } else if (atbCatalog.byWeight && atbCatalog.pricePerKgCents != null) {
        atbPrice = atbCatalog.pricePerKgCents;
        atbOld = catalogAtbOld ?? atbOld;
      }
    }

    const silpoOnSale =
      offerLooksOnSale(silpo?.offer) ||
      Boolean(silpoCatalog?.onSale) ||
      hasSalePrice(silpoPrice, silpoOld);
    const atbOnSale =
      offerLooksOnSale(atb?.offer) ||
      Boolean(atbCatalog?.onSale) ||
      hasSalePrice(atbPrice, atbOld);

    // Title-only personal/ATB promo matches without sale evidence do not qualify
    if (!silpoOnSale && !atbOnSale) continue;

    const silpoOfferTitle =
      silpo?.offer.title ??
      (silpoCatalog ? silpoCatalog.name : null) ??
      null;
    const atbOfferTitle =
      atb?.offer.title ?? (atbCatalog ? atbCatalog.name : null) ?? null;

    const silpoAlts = (silpoVariantMap.get(item) ?? [])
      .filter((h) => hitPassesSanity(h, item.last_price_cents))
      .map(silpoToVariant);
    const atbAlts = (atbVariantMap.get(item) ?? [])
      .filter((h) => hitPassesSanity(h, item.last_price_cents))
      .map(atbToVariant);

    if (silpoSub && silpoCatalog && matchBy !== 'id') {
      matchBy = 'substitute';
    } else if (atbSub && atbCatalog && matchBy !== 'id') {
      matchBy = 'substitute';
    }

    const row: SaleMatch = {
      itemName: item.display_name,
      productKey: item.product_key,
      buyCount: item.buy_count,
      receiptCount: item.receipt_count,
      lastPriceCents: item.last_price_cents,
      matchBy,
      silpoOffer: silpoOfferTitle,
      atbOffer: atbOfferTitle,
      silpoPriceCents: silpoPrice,
      atbPriceCents: atbPrice,
      silpoOldPriceCents: silpoOld,
      atbOldPriceCents: atbOld,
      silpoOnSale,
      atbOnSale,
      bestShop: pickBestShop(silpoPrice, atbPrice),
      score: Math.max(silpo?.score ?? 0, atb?.score ?? 0),
      silpoImageUrl: silpoCatalog?.imageUrl ?? null,
      atbImageUrl: atbCatalog?.imageUrl ?? null,
      silpoUnitLabel:
        silpoCatalog?.byWeight && silpoCatalog.pricePerKgCents != null
          ? '₴/кг'
          : (silpoCatalog?.unitLabel ?? null),
      atbUnitLabel:
        atbCatalog?.byWeight && atbCatalog.pricePerKgCents != null
          ? '₴/кг'
          : (atbCatalog?.unitLabel ?? null),
      silpoSubstitute: silpoSub && silpoPrice != null,
      atbSubstitute: atbSub && atbPrice != null,
      silpoAlternatives: silpoAlts,
      atbAlternatives: atbAlts,
    };
    matches.push(row);
    matchByNorm.set(item.norm_name, row);
  }

  matches.sort((a, b) => b.score - a.score || b.receiptCount - a.receiptCount);

  const oftenBuyPrices = buildOftenBuyPriceRows(items.slice(0, 40), {
    silpoVariantMap,
    atbVariantMap,
    matchByNorm,
  });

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
    note: `${notes.join(' · ')} · stats ${statsCount} · matches ${matches.length}`,
  };
}

function buildOftenBuyPriceRows(
  items: ItemStat[],
  ctx: {
    silpoVariantMap: Map<ItemStat, SilpoCatalogHit[]>;
    atbVariantMap: Map<ItemStat, AtbCatalogHit[]>;
    matchByNorm: Map<string, SaleMatch>;
  },
): OftenBuyPrice[] {
  const out: OftenBuyPrice[] = [];
  const seen = new Set<string>();

  const silpoByNorm = new Map<string, SilpoCatalogHit[]>();
  for (const [item, hits] of ctx.silpoVariantMap) {
    silpoByNorm.set(item.norm_name, hits);
  }
  const atbByNorm = new Map<string, AtbCatalogHit[]>();
  for (const [item, hits] of ctx.atbVariantMap) {
    atbByNorm.set(item.norm_name, hits);
  }

  for (const item of items) {
    if (seen.has(item.norm_name) || isJunkItemName(item.display_name)) continue;
    seen.add(item.norm_name);
    const silpoVariants = (silpoByNorm.get(item.norm_name) ?? [])
      .filter((h) => hitPassesSanity(h, item.last_price_cents))
      .map(silpoToVariant);
    const atbVariants = (atbByNorm.get(item.norm_name) ?? [])
      .filter((h) => hitPassesSanity(h, item.last_price_cents))
      .map(atbToVariant);
    const match = ctx.matchByNorm.get(item.norm_name);
    const silpoBest = bestHit(
      silpoVariants.map((v) => ({
        name: v.name,
        brand: v.brand,
        priceCents: v.priceCents,
        oldPriceCents: v.oldPriceCents,
        productKeys: [],
        onSale: v.onSale,
        pricePerKgCents: v.pricePerKgCents,
        oldPricePerKgCents: v.oldPricePerKgCents,
        byWeight: v.byWeight,
      })),
      item.last_price_cents,
    );
    const atbBest = bestHit(
      atbVariants.map((v) => ({
        name: v.name,
        brand: v.brand,
        priceCents: v.priceCents,
        oldPriceCents: v.oldPriceCents,
        productKeys: [],
        onSale: v.onSale,
        pricePerKgCents: v.pricePerKgCents,
        oldPricePerKgCents: v.oldPricePerKgCents,
        byWeight: v.byWeight,
      })),
      item.last_price_cents,
    );
    // Для вагового в «часто купую» тримаємо порівняльну ₴/кг
    const silpoPrice =
      match?.silpoPriceCents ??
      (silpoBest?.byWeight ? silpoBest.pricePerKgCents : null) ??
      silpoBest?.priceCents ??
      null;
    const atbPrice =
      match?.atbPriceCents ??
      (atbBest?.byWeight ? atbBest.pricePerKgCents : null) ??
      atbBest?.priceCents ??
      null;
    const silpoOld =
      match?.silpoOldPriceCents ??
      (silpoBest?.byWeight ? silpoBest.oldPricePerKgCents : null) ??
      silpoBest?.oldPriceCents ??
      null;
    const atbOld =
      match?.atbOldPriceCents ??
      (atbBest?.byWeight ? atbBest.oldPricePerKgCents : null) ??
      atbBest?.oldPriceCents ??
      null;
    out.push({
      normName: item.norm_name,
      silpoVariants,
      atbVariants,
      silpoPriceCents: silpoPrice,
      atbPriceCents: atbPrice,
      silpoOldPriceCents: silpoOld,
      atbOldPriceCents: atbOld,
      silpoOnSale:
        match?.silpoOnSale ??
        (Boolean(silpoBest?.onSale) || hasSalePrice(silpoPrice, silpoOld)),
      atbOnSale:
        match?.atbOnSale ?? (Boolean(atbBest?.onSale) || hasSalePrice(atbPrice, atbOld)),
    });
  }
  return out;
}

const MISS_TTL_MS = 7 * 86_400_000;

function oftenBuyRowFromVariants(
  item: ItemStat,
  silpoVariants: CatalogVariant[],
  atbVariants: CatalogVariant[],
): OftenBuyPrice {
  const silpoBest = bestHit(
    silpoVariants.map((v) => ({
      name: v.name,
      brand: v.brand,
      priceCents: v.priceCents,
      oldPriceCents: v.oldPriceCents,
      productKeys: [],
      onSale: v.onSale,
      pricePerKgCents: v.pricePerKgCents,
      oldPricePerKgCents: v.oldPricePerKgCents,
      byWeight: v.byWeight,
    })),
    item.last_price_cents,
  );
  const atbBest = bestHit(
    atbVariants.map((v) => ({
      name: v.name,
      brand: v.brand,
      priceCents: v.priceCents,
      oldPriceCents: v.oldPriceCents,
      productKeys: [],
      onSale: v.onSale,
      pricePerKgCents: v.pricePerKgCents,
      oldPricePerKgCents: v.oldPricePerKgCents,
      byWeight: v.byWeight,
    })),
    item.last_price_cents,
  );
  const silpoPrice =
    (silpoBest?.byWeight ? silpoBest.pricePerKgCents : null) ?? silpoBest?.priceCents ?? null;
  const atbPrice =
    (atbBest?.byWeight ? atbBest.pricePerKgCents : null) ?? atbBest?.priceCents ?? null;
  const silpoOld =
    (silpoBest?.byWeight ? silpoBest.oldPricePerKgCents : null) ?? silpoBest?.oldPriceCents ?? null;
  const atbOld =
    (atbBest?.byWeight ? atbBest.oldPricePerKgCents : null) ?? atbBest?.oldPriceCents ?? null;
  return {
    normName: item.norm_name,
    silpoVariants,
    atbVariants,
    silpoPriceCents: silpoPrice,
    atbPriceCents: atbPrice,
    silpoOldPriceCents: silpoOld,
    atbOldPriceCents: atbOld,
    silpoOnSale: Boolean(silpoBest?.onSale) || hasSalePrice(silpoPrice, silpoOld),
    atbOnSale: Boolean(atbBest?.onSale) || hasSalePrice(atbPrice, atbOld),
  };
}

/** Instant UI: rebuild OftenBuyPrice rows from SQLite cache only. */
export async function loadCachedOftenBuyPrices(limit = 40): Promise<OftenBuyPrice[]> {
  const items = await listOftenBuyItems(limit);
  if (!items.length) return [];
  const cache = await loadOftenBuyCache(items.map((i) => i.norm_name));
  return items.map((item) => {
    const entry = cache.get(item.norm_name);
    const silpo = entry?.silpo?.isMiss ? [] : (entry?.silpo?.variants ?? []);
    const atb = entry?.atb?.isMiss ? [] : (entry?.atb?.variants ?? []);
    return oftenBuyRowFromVariants(item, silpo, atb);
  });
}

function cacheFreshMiss(updatedAt: string | undefined, now = Date.now()): boolean {
  if (!updatedAt) return false;
  const ts = Date.parse(updatedAt);
  return Number.isFinite(ts) && now - ts < MISS_TTL_MS;
}

/**
 * Підвантажує / оновлює ціни «Часто купую».
 * Кешовані товари — повторний пошут за назвою варіанта (оновлення ціни);
 * нові / forceRematch — повний пошук; miss кешується.
 */
export async function fillOftenBuyPrices(
  limit = 20,
  opts?: { forceRematchNorms?: string[] },
): Promise<OftenBuyPrice[]> {
  const items = await listOftenBuyItems(limit);
  if (!items.length) return [];

  const force = new Set(opts?.forceRematchNorms ?? []);
  const cache = await loadOftenBuyCache(items.map((i) => i.norm_name));
  const now = Date.now();

  const silpoNeedFull: ItemStat[] = [];
  const silpoNeedPrice: { item: ItemStat; query: string }[] = [];
  const atbNeedFull: ItemStat[] = [];
  const atbNeedPrice: { item: ItemStat; query: string }[] = [];

  for (const item of items) {
    const entry = cache.get(item.norm_name);
    if (shouldLookupStore(item.display_name, 'silpo', { silpo: item.silpo_count, atb: item.atb_count })) {
      const c = entry?.silpo;
      if (!force.has(item.norm_name) && c?.isMiss && cacheFreshMiss(c.updatedAt, now)) {
        // keep miss
      } else if (!force.has(item.norm_name) && c && c.variants.length > 0) {
        silpoNeedPrice.push({ item, query: c.variants[0]!.name });
      } else {
        silpoNeedFull.push(item);
      }
    }
    if (shouldLookupStore(item.display_name, 'atb', { silpo: item.silpo_count, atb: item.atb_count })) {
      const c = entry?.atb;
      // ATB catalog recently moved off multisearch — always retry misses (don't stick on 403 cache).
      if (!force.has(item.norm_name) && c && c.variants.length > 0 && !c.isMiss) {
        atbNeedPrice.push({ item, query: c.variants[0]!.name });
      } else {
        atbNeedFull.push(item);
      }
    }
  }

  const silpoVariantMap = new Map<ItemStat, SilpoCatalogHit[]>();
  const silpoFullQueries = silpoNeedFull.map((i) => lookupQueryForStore(i.display_name, 'silpo').query);
  const silpoPriceQueries = silpoNeedPrice.map((x) => x.query);
  const silpoAllQueries = [...silpoFullQueries, ...silpoPriceQueries];
  if (silpoAllQueries.length) {
    const byQuery = await lookupSilpoVariantsBatch(silpoAllQueries, 6);
    for (const item of silpoNeedFull) {
      const q = lookupQueryForStore(item.display_name, 'silpo').query;
      const hits = byQuery.get(q.trim()) ?? byQuery.get(q) ?? [];
      if (hits.length) silpoVariantMap.set(item, hits);
    }
    for (const { item, query } of silpoNeedPrice) {
      const hits = byQuery.get(query.trim()) ?? byQuery.get(query) ?? [];
      if (hits.length) silpoVariantMap.set(item, hits);
      else {
        // fallback to full query if cached name drifted
        silpoNeedFull.push(item);
      }
    }
  }

  // Retry silpo items whose price lookup failed
  const silpoRetry = silpoNeedFull.filter((item) => !silpoVariantMap.has(item));
  if (silpoRetry.length && silpoNeedPrice.length) {
    const retryQueries = silpoRetry.map((i) => lookupQueryForStore(i.display_name, 'silpo').query);
    const byQuery = await lookupSilpoVariantsBatch(retryQueries, 6);
    for (const item of silpoRetry) {
      const q = lookupQueryForStore(item.display_name, 'silpo').query;
      const hits = byQuery.get(q.trim()) ?? byQuery.get(q) ?? [];
      if (hits.length) silpoVariantMap.set(item, hits);
    }
  }

  const atbJobs = [
    ...atbNeedFull.map((item) => ({
      item,
      query: lookupQueryForStore(item.display_name, 'atb').query,
      allowFallback: false,
    })),
    ...atbNeedPrice.map((x) => ({ ...x, allowFallback: true })),
  ];
  const atbHitByJob = await mapWithLimit(atbJobs, 3, async ({ item, query, allowFallback }) => {
    const hits = await lookupAtbVariants(query, 6);
    if (hits.length) return hits;
    if (allowFallback) {
      const fallback = lookupQueryForStore(item.display_name, 'atb').query;
      if (fallback !== query) {
        const again = await lookupAtbVariants(fallback, 6);
        return again.length ? again : null;
      }
    }
    return null;
  });
  const atbVariantMap = new Map<ItemStat, AtbCatalogHit[]>();
  for (const [job, hits] of atbHitByJob) {
    atbVariantMap.set(job.item, hits);
  }

  const rows = buildOftenBuyPriceRows(items, {
    silpoVariantMap,
    atbVariantMap,
    matchByNorm: new Map(),
  });

  for (const item of items) {
    const row = rows.find((r) => r.normName === item.norm_name);
    const silpoVars = row?.silpoVariants ?? [];
    const atbVars = row?.atbVariants ?? [];
    const lookedSilpo = shouldLookupStore(item.display_name, 'silpo', {
      silpo: item.silpo_count,
      atb: item.atb_count,
    });
    const lookedAtb = shouldLookupStore(item.display_name, 'atb', {
      silpo: item.silpo_count,
      atb: item.atb_count,
    });

    if (lookedSilpo) {
      const prev = cache.get(item.norm_name)?.silpo;
      if (silpoVars.length) {
        await upsertOftenBuyCache({
          normName: item.norm_name,
          store: 'silpo',
          variants: silpoVars,
          isMiss: false,
        });
      } else if (force.has(item.norm_name) || !prev?.isMiss || !cacheFreshMiss(prev.updatedAt, now)) {
        await upsertOftenBuyCache({
          normName: item.norm_name,
          store: 'silpo',
          variants: [],
          isMiss: true,
        });
      }
    }
    if (lookedAtb) {
      const prev = cache.get(item.norm_name)?.atb;
      if (atbVars.length) {
        await upsertOftenBuyCache({
          normName: item.norm_name,
          store: 'atb',
          variants: atbVars,
          isMiss: false,
        });
      } else if (force.has(item.norm_name) || !prev?.isMiss || !cacheFreshMiss(prev.updatedAt, now)) {
        await upsertOftenBuyCache({
          normName: item.norm_name,
          store: 'atb',
          variants: [],
          isMiss: true,
        });
      }
    }
  }

  await pruneOftenBuyCache(items.map((i) => i.norm_name));
  return rows;
}

export function formatSalePrice(cents: number | null, oldCents?: number | null): string {
  if (cents == null) return '—';
  const now = moneyLabel(cents)!;
  if (oldCents != null && oldCents > cents) {
    return `${now} (was ${moneyLabel(oldCents)})`;
  }
  return now;
}
