import { fetchWithTimeout } from '../util/fetchTimeout';
import { collectProductKeys, extractPriceCents } from '../util/match';
import { expandSearchQueries, scoreProductRelevance } from '../util/productRelevance';
import { catalogHitAcceptable, exclusiveStoreForName } from '../util/storeBrands';
import { parsePackInfo, toPricePer100gCents, toPricePerKgCents } from '../util/units';

const SEARCH_URL = 'https://api.multisearch.io/';
const SEARCH_KEY = '63a6d0a760fd2d0562c4061b78e64754';
const SEARCH_SITE_ID = '11280';
const SEARCH_LOCATION = '1075';

export type AtbCatalogHit = {
  name: string;
  brand: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  productKeys: string[];
  onSale: boolean;
  imageUrl: string | null;
  byWeight: boolean;
  unitLabel: string;
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
  pricedPer100g: boolean;
  shelfPer100gCents: number | null;
};

/**
 * ATB multisearch інколи віддає `items` як плоский масив товарів,
 * а інколи як масив масивів (сторінки/чанки). Розгортаємо рекурсивно.
 */
function flattenCatalogItems(items: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (node: unknown) => {
    if (node == null) return;
    if (Array.isArray(node)) {
      for (const x of node) visit(x);
      return;
    }
    if (typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const name = o.name ?? o.title;
    if (typeof name === 'string' && name.trim()) {
      out.push(o);
      return;
    }
    if (o.items != null) visit(o.items);
  };
  visit(items);
  return out;
}

function pickImage(o: Record<string, unknown>): string | null {
  for (const key of ['picture', 'image', 'img', 'thumbnail', 'photo']) {
    const v = o[key];
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  return null;
}

function isByWeight(o: Record<string, unknown>): boolean {
  const params = o.params_data;
  if (params && typeof params === 'object') {
    const v = (params as Record<string, unknown>)['Ваговий'] ?? (params as Record<string, unknown>).weighted;
    if (v === true || v === 'Так' || v === 'так' || v === 'Yes') return true;
    if (v === false || v === 'Ні' || v === 'ні' || v === 'No') return false;
  }
  return false;
}

export async function searchAtbCatalog(query: string, limit = 5): Promise<AtbCatalogHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const url = new URL(SEARCH_URL);
  url.searchParams.set('query', q);
  url.searchParams.set('q', q);
  url.searchParams.set('location', SEARCH_LOCATION);
  url.searchParams.set('p', '1');
  url.searchParams.set('id', SEARCH_SITE_ID);
  url.searchParams.set('lang', 'uk');
  url.searchParams.set('key', SEARCH_KEY);

  const res = await fetchWithTimeout(
    url.toString(),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'okhttp/4.9.2',
      },
    },
    10_000,
  );
  if (!res.ok) throw new Error(`ATB catalog search ${res.status}`);
  const data = (await res.json()) as Record<string, unknown>;
  const groups =
    data && typeof data === 'object'
      ? (((data.results as Record<string, unknown> | undefined)?.item_groups as unknown[]) ?? [])
      : [];

  const hits: AtbCatalogHit[] = [];
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue;
    const items = flattenCatalogItems((group as { items?: unknown }).items);
    for (const o of items) {
      const name = String(o.name ?? '').trim();
      if (!name) continue;
      const brand = typeof o.brand === 'string' && o.brand.trim() ? o.brand.trim() : null;
      const priceCents = extractPriceCents({ price: o.price, newPrice: o.price });
      const oldPriceCents = extractPriceCents({
        price: o.oldprice ?? o.old_price ?? o.oldPrice,
      });
      const byWeight = isByWeight(o);
      const pack = parsePackInfo(name, { byWeightHint: byWeight, store: 'atb' });
      hits.push({
        name,
        brand,
        priceCents,
        oldPriceCents,
        productKeys: collectProductKeys(o),
        onSale: oldPriceCents != null && priceCents != null && priceCents < oldPriceCents,
        imageUrl: pickImage(o),
        byWeight,
        unitLabel: pack.labelUk,
        pricePerKgCents: toPricePerKgCents(priceCents, pack),
        oldPricePerKgCents: toPricePerKgCents(oldPriceCents, pack),
        pricedPer100g: pack.unit === 'per_100g',
        shelfPer100gCents: toPricePer100gCents(priceCents, pack),
      });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

/** Усі прийнятні варіанти АТБ (не лише перший). */
export async function lookupAtbVariants(query: string, limit = 8): Promise<AtbCatalogHit[]> {
  if (exclusiveStoreForName(query) === 'silpo') return [];

  const queries = expandSearchQueries(query);
  const pooled: AtbCatalogHit[] = [];
  const seenRaw = new Set<string>();
  for (const sq of queries.slice(0, 3)) {
    const batch = await searchAtbCatalog(sq, Math.max(limit * 2, 12));
    for (const hit of batch) {
      const key = hit.name.toLowerCase();
      if (seenRaw.has(key)) continue;
      seenRaw.add(key);
      pooled.push(hit);
    }
  }

  const scored: { hit: AtbCatalogHit; score: number }[] = [];
  for (const hit of pooled) {
    if (
      !catalogHitAcceptable({
        queryName: query,
        hitName: hit.name,
        hitBrand: hit.brand,
        targetStore: 'atb',
      })
    ) {
      continue;
    }
    scored.push({
      hit,
      score: scoreProductRelevance(query, hit.name).score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.hit);
}

export async function lookupAtbPrice(query: string): Promise<AtbCatalogHit | null> {
  const hits = await lookupAtbVariants(query, 1);
  return hits[0] ?? null;
}
