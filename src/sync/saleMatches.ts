import { lookupAtbVariants, type AtbCatalogHit } from '../atb/catalog';
import { fetchAtbProposals } from '../atb/proposals';
import { getAtbBearer } from '../atb/auth';
import { isJunkItemName, listItemStats, type ItemStat } from '../db/frequency';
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
  scoreOfferMatch,
} from '../util/match';
import {
  exclusiveStoreForName,
  shouldLookupStore,
} from '../util/storeBrands';

export type SaleMatch = {
  itemName: string;
  productKey: string | null;
  buyCount: number;
  receiptCount: number;
  lastPriceCents: number | null;
  matchBy: 'id' | 'name' | 'catalog';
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
};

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

function bestHit(hits: CatalogHit[]): CatalogHit | undefined {
  if (!hits.length) return undefined;
  const priced = hits.filter((h) => comparableHitPrice(h) != null);
  const onSale = priced.filter((h) => h.onSale);
  const pool = onSale.length ? onSale : priced;
  if (!pool.length) return hits[0];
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

  // Сільпо вітрина (sf-ecom) — без логіну, як АТБ multisearch
  const silpoVariantMap = new Map<ItemStat, SilpoCatalogHit[]>();
  if (silpoProbe.length) {
    const byQuery = await lookupSilpoVariantsBatch(
      silpoProbe.map((i) => i.display_name),
      6,
    );
    for (const item of silpoProbe) {
      const hits = byQuery.get(item.display_name.trim()) ?? [];
      if (hits.length) silpoVariantMap.set(item, hits);
    }
  }
  const atbVariantMap: Map<ItemStat, AtbCatalogHit[]> = await mapWithLimit(
    atbProbe,
    3,
    async (item) => {
      const hits = await lookupAtbVariants(item.display_name, 6);
      return hits.length ? hits : null;
    },
  );

  const silpoPrices = new Map<ItemStat, CatalogHit>();
  for (const [item, hits] of silpoVariantMap) {
    const best = bestHit(hits);
    if (best) silpoPrices.set(item, best);
  }
  const atbPrices = new Map<ItemStat, CatalogHit>();
  for (const [item, hits] of atbVariantMap) {
    const best = bestHit(hits);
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
        if (!silpo) matchBy = 'catalog';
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
        if (!atb) matchBy = 'catalog';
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
      silpo?.offer.title ?? (silpoCatalog?.onSale ? silpoCatalog.name : null) ?? null;
    const atbOfferTitle =
      atb?.offer.title ?? (atbCatalog?.onSale ? atbCatalog.name : null) ?? null;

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
    const silpoVariants = (silpoByNorm.get(item.norm_name) ?? []).map(silpoToVariant);
    const atbVariants = (atbByNorm.get(item.norm_name) ?? []).map(atbToVariant);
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

/**
 * Швидке підвантаження цін для «Часто купую» (АТБ завжди; Сільпо якщо логін).
 */
export async function fillOftenBuyPrices(limit = 20): Promise<OftenBuyPrice[]> {
  const items = (await listItemStats(limit + 10))
    .filter((i) => !isJunkItemName(i.display_name))
    .slice(0, limit);
  if (!items.length) return [];

  const silpoItems = items.filter((item) =>
    shouldLookupStore(item.display_name, 'silpo', {
      silpo: item.silpo_count,
      atb: item.atb_count,
    }),
  );
  const atbItems = items.filter((item) =>
    shouldLookupStore(item.display_name, 'atb', {
      silpo: item.silpo_count,
      atb: item.atb_count,
    }),
  );

  const silpoVariantMap = new Map<ItemStat, SilpoCatalogHit[]>();
  if (silpoItems.length) {
    const byQuery = await lookupSilpoVariantsBatch(
      silpoItems.map((i) => i.display_name),
      6,
    );
    for (const item of silpoItems) {
      const hits = byQuery.get(item.display_name.trim()) ?? [];
      if (hits.length) silpoVariantMap.set(item, hits);
    }
  }
  const atbVariantMap: Map<ItemStat, AtbCatalogHit[]> = await mapWithLimit(
    atbItems,
    3,
    async (item) => {
      const hits = await lookupAtbVariants(item.display_name, 6);
      return hits.length ? hits : null;
    },
  );

  return buildOftenBuyPriceRows(items, {
    silpoVariantMap,
    atbVariantMap,
    matchByNorm: new Map(),
  });
}

export function formatSalePrice(cents: number | null, oldCents?: number | null): string {
  if (cents == null) return '—';
  const now = moneyLabel(cents)!;
  if (oldCents != null && oldCents > cents) {
    return `${now} (was ${moneyLabel(oldCents)})`;
  }
  return now;
}
