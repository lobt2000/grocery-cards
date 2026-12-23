/** Пари «часто купую» ↔ акція: інвертований індекс замість перебору всіх пар. */
import { isPlausibleShelfPriceCents, productKeyMatches } from '../../util/match';
import { parseProductName, type ProductName } from '../../util/productName';
import { incompatibility, rankCompatible } from '../../util/productRelevance';
import { buildIdf, type Idf } from '../../util/similarity';
import { exclusiveStoreForName } from '../../util/storeBrands';
import type { LinkIndex } from './links';
import { pickByScoreThenPrice, quoteOf, type Quote } from './price';
import type { MatchItem, Offer, StoreId } from './types';

export type Best = {
  offer: Offer;
  score: number;
  by: 'id' | 'name';
  confidence: number;
  confirmed: boolean;
};

type Entry = { offer: Offer; parsed: ProductName; quote: Quote | null };

export type OfferIndex = {
  entries: Entry[];
  lookup: Map<string, number[]>;
  idf: Idf;
};

const prefix = (stem: string) => `s:${stem.slice(0, 4)}`;

export function buildOfferIndex(offers: readonly Offer[]): OfferIndex {
  const entries: Entry[] = [];
  const lookup = new Map<string, number[]>();
  const add = (key: string, i: number) => {
    const list = lookup.get(key);
    if (list) list.push(i);
    else lookup.set(key, [i]);
  };
  for (const offer of offers) {
    // Чужа private label у видачі мережі — сміття
    const exclusive = exclusiveStoreForName(offer.title);
    if (exclusive && exclusive !== offer.store) continue;
    const parsed = parseProductName(offer.title);
    const i = entries.length;
    entries.push({
      offer,
      parsed,
      quote: quoteOf(offer.title, offer.priceCents, offer.byWeight, offer.pricePerKgCents),
    });
    for (const stem of new Set(parsed.stems)) add(prefix(stem), i);
    if (parsed.type) add(`t:${parsed.type}`, i);
    for (const k of offer.productKeys) add(`k:${k.slice(k.lastIndexOf(':') + 1)}`, i);
  }
  return { entries, lookup, idf: buildIdf(entries.map((e) => e.parsed.stems)) };
}

export function matchOffers(
  item: MatchItem,
  index: OfferIndex,
  links: LinkIndex,
): { silpo: Best | null; atb: Best | null } {
  const parsed = parseProductName(item.display_name);
  const exclusive = exclusiveStoreForName(item.display_name);

  const ids = new Set<number>();
  const keys = [
    ...parsed.stems.map(prefix),
    ...(parsed.type ? [`t:${parsed.type}`] : []),
    ...(item.product_key ? [`k:${item.product_key.trim()}`] : []),
  ];
  for (const key of keys) for (const i of index.lookup.get(key) ?? []) ids.add(i);
  // Підтверджений товар може не мати жодного спільного слова
  index.entries.forEach((e, i) => {
    if (links(item.norm_name, e.offer.store, e.offer.productKeys, e.offer.title) === 'confirmed') {
      ids.add(i);
    }
  });

  type Candidate = Best & { tier: number; quote: Quote | null };
  const found: Record<StoreId, Candidate[]> = { silpo: [], atb: [] };

  for (const i of ids) {
    const { offer, parsed: hit, quote: raw } = index.entries[i];
    // Неправдоподібна ціна не бере участі в порівнянні (сама пара лишається)
    const quote =
      raw &&
      isPlausibleShelfPriceCents(raw.cents, {
        lastPriceCents: item.last_price_cents,
        byWeight: raw.byWeight,
      })
        ? raw
        : null;
    const verdict = links(item.norm_name, offer.store, offer.productKeys, offer.title);
    if (verdict === 'rejected') continue;
    const confirmed = verdict === 'confirmed';
    const push = (tier: number, score: number, by: Best['by'], confidence: number) =>
      found[offer.store].push({ offer, quote, confirmed, tier, score, by, confidence });

    if (confirmed) {
      push(2, 2000 + item.receipt_count, 'id', 1);
      continue;
    }
    if (exclusive && exclusive !== offer.store) continue;
    if (productKeyMatches(item, offer.productKeys, offer.store)) {
      push(1, 1000 + item.receipt_count, 'id', 1);
      continue;
    }
    if (incompatibility(parsed, hit)) continue;
    const rank = rankCompatible(parsed, hit, index.idf);
    push(0, rank + item.receipt_count, 'name', rank / 100);
  }

  const best = (list: Candidate[]): Best | null => {
    const tier = Math.max(...list.map((c) => c.tier));
    return pickByScoreThenPrice(list.filter((c) => c.tier === tier)) ?? null;
  };
  return { silpo: best(found.silpo), atb: best(found.atb) };
}
