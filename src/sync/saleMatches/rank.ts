/** Ранжування варіантів каталогу для одного товару (сумісність уже перевірив каталог). */
import { isPlausibleShelfPriceCents } from '../../util/match';
import { parseProductName, type ProductName } from '../../util/productName';
import { rankCompatible } from '../../util/productRelevance';
import { buildIdf } from '../../util/similarity';
import { lookupQueryForStore } from '../../util/storeBrands';
import { externalKeyOf, type LinkIndex } from './links';
import { compareQuotes, pickByScoreThenPrice, quoteOf } from './price';
import type { CatalogHit, CatalogVariant, MatchItem } from './types';

const MAX_ALTERNATIVES = 6;
/** Замінники з різницею в схожості до цього порогу вважаємо рівними. */
const SUBSTITUTE_WINDOW = 0.05;

const sizeOf = (p: ProductName) => p.volumeMl ?? p.weightG;

/** 0 — та сама фасовка; невідома гірша за будь-яку допустиму (±15%). */
function packDistance(query: ProductName, hit: CatalogHit): number {
  const want = sizeOf(query);
  if (!want || hit.byWeight) return 0;
  const got = sizeOf(parseProductName(hit.name));
  return got ? Math.abs(got - want) / want : 0.2;
}

/** Відкидає відхилені й неправдоподібні за ціною, позначає підтверджені, сортує за схожістю. */
export function rankHits(item: MatchItem, hits: readonly CatalogHit[], links: LinkIndex): CatalogHit[] {
  const idf = buildIdf(hits.map((h) => parseProductName(h.name).stems));
  const out: CatalogHit[] = [];
  const distance = new Map<CatalogHit, number>();
  for (const h of hits) {
    const sane = isPlausibleShelfPriceCents(
      h.byWeight ? (h.pricePerKgCents ?? h.priceCents) : h.priceCents,
      { lastPriceCents: item.last_price_cents, byWeight: h.byWeight },
    );
    if (!sane) continue;
    const verdict = links(item.norm_name, h.store, h.productKeys, h.name);
    if (verdict === 'rejected') continue;
    const confirmed = verdict === 'confirmed';
    const { query, substitute } = lookupQueryForStore(item.display_name, h.store);
    const q = parseProductName(query);
    const ranked: CatalogHit = {
      ...h,
      externalKey: externalKeyOf(h.productKeys, h.name),
      confirmed,
      substitute,
      confidence: confirmed ? 1 : rankCompatible(q, parseProductName(h.name), idf) / 100,
    };
    if (substitute) distance.set(ranked, packDistance(q, ranked));
    out.push(ranked);
  }
  return out.sort(
    (a, b) =>
      Number(b.confirmed) - Number(a.confirmed) ||
      (b.confidence ?? 0) - (a.confidence ?? 0) ||
      (distance.get(a) ?? 0) - (distance.get(b) ?? 0),
  );
}

const quote = (h: CatalogHit) => quoteOf(h.name, h.priceCents, h.byWeight, h.pricePerKgCents);

/** Замінник: схожість → близькість фасовки → акція → ціна за одиницю. */
function bestSubstitute(ranked: readonly CatalogHit[], itemName: string): CatalogHit {
  const q = parseProductName(lookupQueryForStore(itemName, ranked[0].store).query);
  const top = ranked[0].confidence ?? 0;
  return ranked
    .filter((h) => (h.confidence ?? 0) >= top - SUBSTITUTE_WINDOW)
    .reduce((best, h) => {
      const byPack = packDistance(q, h) - packDistance(q, best);
      if (byPack !== 0) return byPack < 0 ? h : best;
      if (h.onSale !== best.onSale) return h.onSale ? h : best;
      const a = quote(h);
      const b = quote(best);
      const diff = a && b ? compareQuotes(a, b) : null;
      return diff != null && diff < 0 ? h : best;
    });
}

/**
 * Підтверджений; інакше серед акційних (або всіх з ціною) — схожість, потім ціна за одиницю.
 * `itemName` потрібен замінникам, щоб порівняти фасовку з чеком.
 */
export function bestHit(ranked: readonly CatalogHit[], itemName = ''): CatalogHit | undefined {
  const confirmed = ranked.find((h) => h.confirmed);
  if (confirmed) return confirmed;
  if (ranked[0]?.substitute) return bestSubstitute(ranked, itemName);
  const priced = ranked
    .map((hit) => ({ hit, score: Math.round((hit.confidence ?? 0) * 100), quote: quote(hit) }))
    .filter((s) => s.quote);
  const onSale = priced.filter((s) => s.hit.onSale);
  return pickByScoreThenPrice(onSale.length ? onSale : priced)?.hit ?? ranked[0];
}

export function toAlternatives(ranked: readonly CatalogHit[] | undefined): CatalogVariant[] {
  return (ranked ?? []).slice(0, MAX_ALTERNATIVES);
}
