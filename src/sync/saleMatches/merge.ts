/** Зведення акції та варіанта каталогу в один рядок «On sale». */
import { normalizeItemName } from '../../db/frequency';
import { hasSalePrice, isPlausibleShelfPriceCents } from '../../util/match';
import { externalKeyOf } from './links';
import { mergeTags } from './promos';
import type { Best } from './offerMatch';
import { pickBestShop, quoteOf, type Quote } from './price';
import { toAlternatives } from './rank';
import type { CatalogHit, Offer, PromoTag, SaleMatch } from './types';

type Side = {
  title: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  onSale: boolean;
  quote: Quote | null;
  imageUrl: string | null;
  unitLabel: string | null;
  externalKey: string | null;
  confirmed: boolean;
  confidence: number | null;
  substitute: boolean;
  promos: PromoTag[];
  productId: string | null;
};

/** Ціна в порівняльній одиниці: вагове — ₴/кг. */
export function comparable(x: {
  byWeight: boolean;
  priceCents: number | null;
  oldPriceCents: number | null;
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
}): { price: number | null; old: number | null; perKg: boolean } {
  if (x.byWeight && x.pricePerKgCents != null) {
    return { price: x.pricePerKgCents, old: x.oldPricePerKgCents, perKg: true };
  }
  return { price: x.priceCents, old: x.oldPriceCents, perKg: false };
}

function sameProduct(offer: Offer, hit: CatalogHit): boolean {
  return (
    offer.productKeys.some((k) => hit.productKeys.includes(k)) ||
    normalizeItemName(offer.title) === normalizeItemName(hit.name)
  );
}

export function mergeSide(
  best: Best | null,
  hit: CatalogHit | undefined,
  lastPriceCents?: number | null,
): Side {
  const offer = best?.offer;
  const same = Boolean(offer && hit && sameProduct(offer, hit));
  const raw = offer ? comparable(offer) : null;
  const own =
    raw && isPlausibleShelfPriceCents(raw.price, { lastPriceCents, byWeight: raw.perKg })
      ? raw
      : null;
  const offerOnSale = Boolean(offer?.onSale) || hasSalePrice(own?.price, own?.old);

  // Ціну іншого товару не підмішуємо: беремо або офер, або каталог цілком
  if (best && offer && own && own.price != null && (same || offerOnSale || !hit?.onSale)) {
    const listed = same && hit ? comparable(hit) : null;
    // Той самий ваговий товар: каталожна ₴/кг надійніша за вітринну ₴/100 г
    const c = listed?.perKg ? { ...listed, old: listed.old ?? own.old } : own;
    return {
      // Персональні пропозиції Сільпо названі «за мінеральну воду …»: назва каталогу зрозуміліша
      title: same && hit ? hit.name : offer.title,
      priceCents: c.price,
      oldPriceCents: c.old,
      onSale: offerOnSale || Boolean(same && hit?.onSale) || hasSalePrice(c.price, c.old),
      quote: quoteOf(offer.title, c.price, c.perKg, c.price),
      imageUrl: same ? (hit?.imageUrl ?? null) : null,
      unitLabel: c.perKg ? '₴/кг' : same ? (hit?.unitLabel ?? null) : null,
      externalKey: externalKeyOf(offer.productKeys, offer.title),
      confirmed: best.confirmed || Boolean(same && hit?.confirmed),
      confidence: best.confidence,
      substitute: false,
      promos: same ? mergeTags(offer.promos, hit?.promos) : (offer.promos ?? []),
      productId: (same ? hit?.productId : null) ?? offer.productId ?? null,
    };
  }

  const listed = hit ? comparable(hit) : null;
  const onSale = Boolean(hit?.onSale) || hasSalePrice(listed?.price, listed?.old);
  const fromHit = hit && (onSale || !offer) ? hit : null;
  const substitute = Boolean(hit?.substitute) && listed?.price != null;
  return {
    // Замінник показуємо з назвою навіть без акції — інакше не видно, що це за товар
    title: fromHit ? (onSale || substitute ? fromHit.name : null) : (offer?.title ?? null),
    substitute,
    priceCents: listed?.price ?? null,
    oldPriceCents: listed?.old ?? null,
    onSale,
    quote: hit && listed ? quoteOf(hit.name, listed.price, listed.perKg, listed.price) : null,
    imageUrl: hit?.imageUrl ?? null,
    unitLabel: listed?.perKg ? '₴/кг' : (hit?.unitLabel ?? null),
    externalKey: fromHit
      ? (fromHit.externalKey ?? externalKeyOf(fromHit.productKeys, fromHit.name))
      : offer
        ? externalKeyOf(offer.productKeys, offer.title)
        : null,
    confirmed: fromHit ? Boolean(fromHit.confirmed) : Boolean(best?.confirmed),
    confidence: fromHit ? (fromHit.confidence ?? null) : (best?.confidence ?? null),
    promos: hit?.promos ?? [],
    productId: hit?.productId ?? null,
  };
}

export function buildSaleRow(
  item: {
    norm_name: string;
    display_name: string;
    product_key: string | null;
    buy_count: number;
    receipt_count: number;
    last_price_cents: number | null;
  },
  offers: { silpo: Best | null; atb: Best | null },
  hits: { silpo?: CatalogHit; atb?: CatalogHit },
  alternatives: { silpo?: CatalogHit[]; atb?: CatalogHit[] } = {},
): SaleMatch | null {
  const silpo = mergeSide(offers.silpo, hits.silpo, item.last_price_cents);
  const atb = mergeSide(offers.atb, hits.atb, item.last_price_cents);
  // Title-only personal/ATB promo matches without sale evidence do not qualify
  if (!silpo.onSale && !atb.onSale) return null;

  const offerScore = Math.max(offers.silpo?.score ?? 0, offers.atb?.score ?? 0);
  const catalogScore =
    Math.round(Math.max(silpo.confidence ?? 0, atb.confidence ?? 0) * 100) + item.receipt_count;
  return {
    itemName: item.display_name,
    itemNorm: item.norm_name,
    productKey: item.product_key,
    buyCount: item.buy_count,
    receiptCount: item.receipt_count,
    lastPriceCents: item.last_price_cents,
    matchBy:
      offers.silpo?.by === 'id' || offers.atb?.by === 'id'
        ? 'id'
        : silpo.substitute || atb.substitute
          ? 'substitute'
          : offers.silpo || offers.atb
          ? 'name'
          : 'catalog',
    silpoOffer: silpo.title,
    atbOffer: atb.title,
    silpoPriceCents: silpo.priceCents,
    atbPriceCents: atb.priceCents,
    silpoOldPriceCents: silpo.oldPriceCents,
    atbOldPriceCents: atb.oldPriceCents,
    silpoOnSale: silpo.onSale,
    atbOnSale: atb.onSale,
    bestShop: pickBestShop(silpo.quote, atb.quote),
    score: offers.silpo || offers.atb ? offerScore : catalogScore,
    silpoImageUrl: silpo.imageUrl,
    atbImageUrl: atb.imageUrl,
    silpoUnitLabel: silpo.unitLabel,
    atbUnitLabel: atb.unitLabel,
    silpoExternalKey: silpo.externalKey,
    atbExternalKey: atb.externalKey,
    silpoConfirmed: silpo.confirmed,
    atbConfirmed: atb.confirmed,
    silpoConfidence: silpo.confidence,
    atbConfidence: atb.confidence,
    silpoSubstitute: silpo.substitute,
    atbSubstitute: atb.substitute,
    silpoAlternatives: toAlternatives(alternatives.silpo),
    atbAlternatives: toAlternatives(alternatives.atb),
    silpoPromos: silpo.promos,
    atbPromos: atb.promos,
    silpoProductId: silpo.productId,
    atbProductId: atb.productId,
  };
}
