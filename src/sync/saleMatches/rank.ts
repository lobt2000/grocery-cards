/** Ранжування варіантів каталогу для одного товару (сумісність уже перевірив каталог). */
import { parseProductName } from '../../util/productName';
import { rankCompatible } from '../../util/productRelevance';
import { buildIdf } from '../../util/similarity';
import { externalKeyOf, type LinkIndex } from './links';
import { pickByScoreThenPrice, quoteOf } from './price';
import type { CatalogHit, MatchItem } from './types';

/** Відкидає відхилені, позначає підтверджені, сортує за схожістю. */
export function rankHits(item: MatchItem, hits: readonly CatalogHit[], links: LinkIndex): CatalogHit[] {
  const q = parseProductName(item.display_name);
  const idf = buildIdf(hits.map((h) => parseProductName(h.name).stems));
  const out: CatalogHit[] = [];
  for (const h of hits) {
    const verdict = links(item.norm_name, h.store, h.productKeys, h.name);
    if (verdict === 'rejected') continue;
    const confirmed = verdict === 'confirmed';
    out.push({
      ...h,
      externalKey: externalKeyOf(h.productKeys, h.name),
      confirmed,
      confidence: confirmed ? 1 : rankCompatible(q, parseProductName(h.name), idf) / 100,
    });
  }
  return out.sort(
    (a, b) => Number(b.confirmed) - Number(a.confirmed) || (b.confidence ?? 0) - (a.confidence ?? 0),
  );
}

/** Підтверджений; інакше серед акційних (або всіх з ціною) — схожість, потім ціна за одиницю. */
export function bestHit(ranked: readonly CatalogHit[]): CatalogHit | undefined {
  const confirmed = ranked.find((h) => h.confirmed);
  if (confirmed) return confirmed;
  const priced = ranked
    .map((hit) => ({
      hit,
      score: Math.round((hit.confidence ?? 0) * 100),
      quote: quoteOf(hit.name, hit.priceCents, hit.byWeight, hit.pricePerKgCents),
    }))
    .filter((s) => s.quote);
  const onSale = priced.filter((s) => s.hit.onSale);
  return pickByScoreThenPrice(onSale.length ? onSale : priced)?.hit ?? ranked[0];
}
