import { fetchWithTimeout } from '../util/fetchTimeout';
import { isAuthError } from '../util/http';
import { pickBestObjectArray } from '../util/jsonShape';
import {
  collectProductKeys,
  extractPriceCents,
  isPlausibleShelfPriceCents,
} from '../util/match';
import { silpoListTags } from '../sync/saleMatches/promos';
import type { PromoTag } from '../sync/saleMatches/types';
import { rememberBrand } from '../util/brandLexicon';
import { parseProductName } from '../util/productName';
import { expandSearchQueries, scoreProductRelevance } from '../util/productRelevance';
import { catalogHitAcceptable, exclusiveStoreForName } from '../util/storeBrands';
import {
  parsePackInfo,
  toPricePer100gCents,
  toPricePerKgCents,
  type PackInfo,
} from '../util/units';
import { clearSilpoContextCache, resolveSilpoContext } from './context';
import { mcpCall } from './rpc';

/** Публічний каталог вітрини — без логіну (як ATB multisearch). */
const ECOM_API = 'https://sf-ecom-api.silpo.ua/v1/uk';
/** Типова філія з community-прикладів; zero-UUID теж працює для пошуку. */
const DEFAULT_BRANCH_ID = '1edb6b53-596c-6d06-b5f0-b5ff7ea46636';
const IMAGE_BASE = 'https://images.silpo.ua/products/300x300/webp';

export type SilpoCatalogHit = {
  name: string;
  brand: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  productKeys: string[];
  onSale: boolean;
  title?: string;
  imageUrl: string | null;
  byWeight: boolean;
  unitLabel: string;
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
  /** Каталожна ціна була за 100 г (потрібно ×10 до кг). */
  pricedPer100g: boolean;
  shelfPer100gCents: number | null;
  /** `externalProductId` — ключ деталей товару (дати акцій). */
  productId: string | null;
  /** Акції з рядка списку (без дат). */
  promos: PromoTag[];
};

/** Kept for existing callers; the context cache is shared with order sync. */
export function clearSilpoCatalogContextCache(): void {
  clearSilpoContextCache();
}

function isPer100Ratio(value: unknown): boolean {
  const s = String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, '');
  return (
    s === '100г' ||
    s === '100g' ||
    s === 'за100г' ||
    value === '100g' ||
    value === 'per_100g'
  );
}

function isPerKgRatio(value: unknown): boolean {
  const s = String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, '');
  return s === 'кг' || s === 'kg' || s === 'закг';
}

/**
 * Важливо: у ecom `price` прив’язаний до `ratio`, а не до `displayRatio`.
 * Часто ratio=кг, displayRatio=100г (вітрина ділить на 10) — тоді НЕ множимо ×10.
 * Якщо ratio/priceUnit = 100г — множимо ×10 до ₴/кг.
 */
function packFromSilpoRow(name: string, o: Record<string, unknown>): PackInfo {
  const ratio = o.ratio;
  const displayRatio = o.displayRatio;
  const weighted =
    o.weighted === true ||
    o.isWeighted === true ||
    isPerKgRatio(ratio) ||
    isPer100Ratio(ratio);

  const shelfShowsPer100g = isPer100Ratio(displayRatio);

  if (isPerKgRatio(ratio)) {
    return {
      unit: 'per_kg',
      packGrams: 1000,
      byWeight: true,
      labelUk: '₴/кг',
      shelfShowsPer100g,
    };
  }
  if (isPer100Ratio(ratio) || isPer100Ratio(o.priceUnit)) {
    return {
      unit: 'per_100g',
      packGrams: 100,
      byWeight: true,
      labelUk: '₴/100 г',
      shelfShowsPer100g: true,
    };
  }
  if (String(ratio ?? '').toLowerCase() === 'шт' || String(ratio ?? '').toLowerCase() === 'уп') {
    return parsePackInfo(name, { byWeightHint: false, store: 'silpo' });
  }

  // Немає ratio: евристика — вагове Сільпо на вітрині часто 100 г,
  // але без явного ratio не гадаємо ×10 (краще ₴/кг ніж помилкове ×10).
  if (weighted) {
    return {
      unit: 'per_kg',
      packGrams: 1000,
      byWeight: true,
      labelUk: '₴/кг',
      shelfShowsPer100g: shelfShowsPer100g || true,
    };
  }
  return parsePackInfo(name, { byWeightHint: false, store: 'silpo' });
}

/**
 * Сільпо майже ніколи не пише фасовку в назві («Молоко «Ферма» 2,5%»), вона лише в `displayRatio`
 * («900г», «0,75л», «4*100г», «10шт»). Без неї не працюють ні фільтр фасовки, ні ціна за кг.
 * Для вагового `displayRatio` — це підпис ціни («100г»), а не фасовка.
 */
export function withPackSize(title: string, o: Record<string, unknown>): string {
  const ratio = String(o.ratio ?? '').trim().toLowerCase();
  if (ratio !== 'шт' && ratio !== 'уп') return title;
  const label = typeof o.displayRatio === 'string' ? o.displayRatio.trim() : '';
  if (!/^\d/.test(label)) return title;
  const p = parseProductName(title);
  if (p.volumeMl || p.weightG || p.count) return title;
  return `${title} ${label}`;
}

function silpoImageUrl(icon: unknown): string | null {
  if (typeof icon !== 'string' || !icon.trim()) return null;
  if (/^https?:\/\//i.test(icon)) return icon;
  return `${IMAGE_BASE}/${icon.replace(/^\//, '')}`;
}

function mapProduct(row: unknown): SilpoCatalogHit | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const o = row as Record<string, unknown>;
  const title = String(o.title ?? o.name ?? o.productName ?? '').trim();
  if (!title) return null;
  const name = withPackSize(title, o);

  // Критично: `displayPrice` при displayRatio=100г — це ₴/100 г (24.62),
  // а `price` при ratio=кг — справжня ₴/кг (246.17). НЕ брати displayPrice першим.
  const priceCents =
    extractPriceCents({
      price: o.price,
      newPrice: o.promoPrice ?? o.cardPrice,
    }) ??
    extractPriceCents({
      price: o.displayPrice,
    });
  const basePriceCents = extractPriceCents({ price: o.price });
  // specialPrices type "every" = «кожна N-та за 0.19»: умова акції, а не ціна на полиці
  const special = Array.isArray(o.specialPrices) ? o.specialPrices[0] : null;
  const specialType = (special as { type?: unknown } | null)?.type ?? null;
  const promoCents = special ? extractPriceCents(special) : null;
  const useSpecialPromo =
    promoCents != null &&
    priceCents != null &&
    promoCents < priceCents &&
    specialType !== 'every' &&
    isPlausibleShelfPriceCents(promoCents, { lastPriceCents: priceCents });
  const now = useSpecialPromo ? promoCents : priceCents;
  const old =
    extractPriceCents({
      price: o.oldPrice ?? o.fullPrice ?? o.regularPrice ?? o.strikePrice,
    }) ??
    extractPriceCents({
      price: o.displayOldPrice,
    }) ??
    // Promo/card price won over `price` (same unit) → regular price is the strike-through.
    (basePriceCents != null && now != null && now < basePriceCents ? basePriceCents : null);
  const brandRaw =
    o.brandTitle ?? o.brand ?? o.brandName ?? o.trademark ?? o.producer ?? o.companyName;
  const brand =
    typeof brandRaw === 'string' && brandRaw.trim() && brandRaw.trim() !== 'Без ТМ'
      ? brandRaw.trim()
      : null;
  rememberBrand(brand);
  // Назва без доданої фасовки: «… 100г» тут означало б ціну за 100 г
  const pack = packFromSilpoRow(title, o);
  const imageUrl =
    silpoImageUrl(o.icon) ??
    (typeof o.image === 'string' ? silpoImageUrl(o.image) : null) ??
    (typeof o.imageUrl === 'string' ? o.imageUrl : null);

  // Вітринна ₴/100 г: або з displayPrice, або price/10 якщо API вже в кг
  const shelfFromDisplay = isPer100Ratio(o.displayRatio)
    ? extractPriceCents({ price: o.displayPrice })
    : null;

  return {
    name,
    brand,
    priceCents: now,
    oldPriceCents: old,
    productKeys: collectProductKeys(row),
    onSale:
      useSpecialPromo ||
      (old != null && now != null && now < old) ||
      (specialType === 'every' && promoCents != null && priceCents != null),
    title: name,
    imageUrl,
    byWeight: pack.byWeight,
    unitLabel: pack.labelUk,
    pricePerKgCents: toPricePerKgCents(now, pack),
    oldPricePerKgCents: toPricePerKgCents(old, pack),
    pricedPer100g: pack.unit === 'per_100g',
    shelfPer100gCents: shelfFromDisplay ?? toPricePer100gCents(now, pack),
    productId: o.externalProductId != null ? String(o.externalProductId) : null,
    promos: silpoListTags(o),
  };
}

function filterPass(query: string, hits: SilpoCatalogHit[], limit: number, ignoreBrand: boolean) {
  const scored: { hit: SilpoCatalogHit; score: number }[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    const accepted = catalogHitAcceptable({
      queryName: query,
      hitName: hit.name,
      hitBrand: hit.brand,
      targetStore: 'silpo',
      ignoreBrand,
    });
    if (!accepted) continue;
    const key = hit.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    scored.push({
      hit,
      score: scoreProductRelevance(query, hit.name, { hitBrand: hit.brand, ignoreBrand }).score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.hit);
}

/** Той самий бренд; якщо мережа його не продає (Наша Ряба в Сільпо) — замінники іншого бренду. */
function filterHits(query: string, rows: unknown[], limit: number): SilpoCatalogHit[] {
  const hits = rows.map(mapProduct).filter((h): h is SilpoCatalogHit => h != null);
  const strict = filterPass(query, hits, limit, false);
  return strict.length ? strict : filterPass(query, hits, limit, true);
}

async function fetchSilpoEcomRaw(search: string, fetchLimit: number): Promise<unknown[]> {
  const url = new URL(`${ECOM_API}/branches/${DEFAULT_BRANCH_ID}/products`);
  url.searchParams.set('search', search);
  url.searchParams.set('limit', String(fetchLimit));
  url.searchParams.set('inStock', 'true');

  const res = await fetchWithTimeout(
    url.toString(),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; grocery-cards/1.0)',
      },
    },
    12_000,
  );
  if (!res.ok) throw new Error(`Silpo ecom search ${res.status}`);
  const data = (await res.json()) as { items?: unknown[] };
  return Array.isArray(data.items) ? data.items : [];
}

/**
 * Деталі товару (публічно): `promotionsDetails` з назвами й датами акцій. 404 → null.
 * `productId` — `externalProductId` з рядка списку.
 */
export async function fetchSilpoProductDetail(productId: string): Promise<Record<string, unknown> | null> {
  const url = `${ECOM_API}/branches/${DEFAULT_BRANCH_ID}/products/${encodeURIComponent(productId)}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; grocery-cards/1.0)',
      },
    },
    12_000,
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Silpo product ${res.status}`);
  const data = (await res.json()) as unknown;
  return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
}

/** EAN/UPC: однакові в обох мережах. Пошук Сільпо за ним віддає рівно цей товар. */
const BARCODE_RE = /^\d{8,14}$/;

/**
 * Товар за штрихкодом (з чека АТБ). Порожньо — Сільпо його не продає (або немає в наявності).
 * Більше двох результатів — це вже не точний збіг, а повнотекстовий пошук цифр.
 */
export async function searchSilpoByBarcode(barcode: string): Promise<SilpoCatalogHit[]> {
  const code = barcode.trim();
  if (!BARCODE_RE.test(code)) return [];
  const rows = await fetchSilpoEcomRaw(code, 3);
  if (!rows.length || rows.length > 2) return [];
  return rows
    .map(mapProduct)
    .filter((h): h is SilpoCatalogHit => h != null)
    .map((h) => ({ ...h, productKeys: [...new Set([code, ...h.productKeys])] }));
}

/** Stop expanding the search once this many acceptable hits are found. */
const ENOUGH_HITS = 3;

/** Основний шлях: вітринний REST без OAuth. */
export async function searchSilpoEcom(query: string, limit = 8): Promise<SilpoCatalogHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (exclusiveStoreForName(q) === 'atb') return [];

  const queries = expandSearchQueries(q, 'silpo');
  const fetchLimit = Math.max(limit * 3, 16);
  let failure: unknown = null;
  const fetchOne = async (sq: string) => {
    try {
      return await fetchSilpoEcomRaw(sq, fetchLimit);
    } catch (e) {
      failure = e;
      return [] as unknown[];
    }
  };
  // Progressive: the exact query usually suffices; broader variants (in parallel) only when it
  // yields too few acceptable hits — keeps a cold refresh near 1 request per item, not 4.
  const first = await fetchOne(queries[0] ?? q);
  let hits = filterHits(q, first, limit);
  if (hits.length < Math.min(limit, ENOUGH_HITS) && queries.length > 1) {
    const rest = await Promise.all(queries.slice(1, 5).map(fetchOne));
    hits = filterHits(q, [...first, ...rest.flat()], limit);
  }
  // Empty because a request failed is not a real miss — callers must not cache it.
  if (!hits.length && failure) throw failure;
  return hits;
}

/** In-store promotions via MCP (потрібен логін). */
export async function fetchSilpoPromotionProducts(limit = 80): Promise<SilpoCatalogHit[]> {
  try {
    const call = (tool: string, args?: Record<string, unknown>) =>
      mcpCall(tool, args, { timeoutMs: 20_000 });
    const ctx = await resolveSilpoContext(call);
    const data = await call('silpo_get_promotions', { ...ctx, limit });
    const rows = pickBestObjectArray(data);
    return rows.map(mapProduct).filter(Boolean) as SilpoCatalogHit[];
  } catch (e) {
    if (isAuthError(e)) throw e;
    return [];
  }
}

/**
 * Batch через ecom API (паралельно, без логіну).
 * MCP більше не блокує «Часто купую».
 * A query whose search failed is absent from the map (an empty list is a real miss).
 */
export type SilpoLookup = { query: string; barcode?: string | null };

/** Штрихкод спершу (точний товар), інакше пошук за назвою. */
async function lookupOne(item: SilpoLookup, limit: number): Promise<SilpoCatalogHit[]> {
  if (item.barcode && BARCODE_RE.test(item.barcode.trim())) {
    try {
      const exact = await searchSilpoByBarcode(item.barcode);
      if (exact.length) return exact;
    } catch {
      // name search below
    }
  }
  return searchSilpoEcom(item.query, limit);
}

/**
 * Keyed by query (plain strings) or by `query + barcode` for lookups with a barcode — use
 * `silpoLookupKey`. A lookup whose search failed is absent from the map (empty list = real miss).
 */
export async function lookupSilpoVariantsBatch(
  lookups: (string | SilpoLookup)[],
  limitPerQuery = 6,
): Promise<Map<string, SilpoCatalogHit[]>> {
  const out = new Map<string, SilpoCatalogHit[]>();
  const unique = new Map<string, SilpoLookup>();
  for (const l of lookups) {
    const item = typeof l === 'string' ? { query: l } : l;
    const query = item.query.trim();
    if (!query) continue;
    unique.set(silpoLookupKey({ ...item, query }), { ...item, query });
  }

  const queue = [...unique.entries()];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const next = queue.shift();
      if (!next) return;
      try {
        out.set(next[0], await lookupOne(next[1], limitPerQuery));
      } catch {
        // left out of the map
      }
    }
  });
  await Promise.all(workers);
  return out;
}

export function silpoLookupKey(item: SilpoLookup): string {
  const code = item.barcode?.trim();
  return code && BARCODE_RE.test(code) ? `${item.query.trim()}\u0000${code}` : item.query.trim();
}

export async function lookupSilpoVariants(query: string, limit = 8): Promise<SilpoCatalogHit[]> {
  if (exclusiveStoreForName(query) === 'atb') return [];
  try {
    return await searchSilpoEcom(query, limit);
  } catch {
    return [];
  }
}
