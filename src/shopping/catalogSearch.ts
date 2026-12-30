import { searchAtbCatalog, type AtbCatalogHit } from '../atb/catalog';
import { searchSilpoCatalog, type SilpoCatalogHit } from '../silpo/catalog';
import { normalizeItemName } from '../util/itemName';
import { stemUk } from '../util/productName';
import type { Store } from './picked';

export type CatalogItem = {
  key: string;
  store: Store;
  name: string;
  normName: string;
  /** Shelf price; per kg when `perKg`. */
  cents: number | null;
  /** Regular price, only while the current one is lower. */
  oldCents: number | null;
  perKg: boolean;
  imageUrl: string | null;
};

export const MIN_QUERY = 3;
const MAX_ITEMS = 30;

type Hit = Pick<
  SilpoCatalogHit & AtbCatalogHit,
  | 'name'
  | 'brand'
  | 'priceCents'
  | 'oldPriceCents'
  | 'byWeight'
  | 'pricePerKgCents'
  | 'oldPricePerKgCents'
  | 'imageUrl'
>;

/**
 * Best matches first: names with more of the typed words, then those that start with one («Молоко…»
 * before «Сир з молока»); otherwise the shop's order. Hits with none of the words go only when others
 * have some: for a typo or «мілка» (Milka) the shop's fuzzy guess is all there is.
 */
export function rankHits<T extends { name: string; brand: string | null }>(query: string, hits: T[]): T[] {
  const words = normalizeItemName(query).split(' ').filter(Boolean).map(stemUk);
  const scored = hits.map((hit, i) => {
    const tokens = normalizeItemName(`${hit.name} ${hit.brand ?? ''}`).split(' ');
    const matched = words.filter((w) => tokens.some((x) => x.startsWith(w))).length;
    const leads = words.some((w) => tokens[0]?.startsWith(w)) ? 1 : 0;
    return { hit, i, matched, score: matched * 2 + leads };
  });
  const any = scored.some((s) => s.matched > 0);
  return scored
    .filter((s) => !any || s.matched > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((s) => s.hit);
}

export function toCatalogItems(store: Store, query: string, hits: Hit[]): CatalogItem[] {
  const out = new Map<string, CatalogItem>();
  for (const h of rankHits(query, hits)) {
    const normName = normalizeItemName(h.name);
    if (!normName || out.has(normName)) continue;
    const perKg = h.byWeight && h.pricePerKgCents != null;
    const cents = perKg ? h.pricePerKgCents : h.priceCents;
    const old = perKg ? h.oldPricePerKgCents : h.oldPriceCents;
    out.set(normName, {
      key: `${store}:${normName}`,
      store,
      name: h.name,
      normName,
      cents,
      oldCents: old != null && cents != null && old > cents ? old : null,
      perKg,
      imageUrl: h.imageUrl,
    });
    if (out.size >= MAX_ITEMS) break;
  }
  return [...out.values()];
}

const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 60;
const cache = new Map<string, { at: number; items: CatalogItem[] }>();

/** One shop's results. Throws when the shop can't be reached (never cached). */
export async function searchStore(store: Store, query: string): Promise<CatalogItem[]> {
  const q = query.trim().replace(/\s+/g, ' ');
  const key = `${store}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.items;
  const hits = store === 'silpo' ? await searchSilpoCatalog(q) : await searchAtbCatalog(q, MAX_ITEMS);
  const items = toCatalogItems(store, q, hits);
  cache.set(key, { at: Date.now(), items });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return items;
}
