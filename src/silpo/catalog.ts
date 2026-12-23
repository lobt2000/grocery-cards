import { getValidAccessToken } from './mcpAuth';
import { fetchWithTimeout } from '../util/fetchTimeout';
import { pickBestObjectArray } from '../util/jsonShape';
import { collectProductKeys, extractPriceCents, isPlausibleShelfPriceCents } from '../util/match';
import { expandSearchQueries, scoreProductRelevance } from '../util/productRelevance';
import { catalogHitAcceptable, exclusiveStoreForName } from '../util/storeBrands';
import {
  parsePackInfo,
  toPricePer100gCents,
  toPricePerKgCents,
  type PackInfo,
} from '../util/units';

const MCP_URL = 'https://mcp.silpo.ua/mcp';
/** Публічний каталог вітрини — без логіну (як ATB multisearch). */
const ECOM_API = 'https://sf-ecom-api.silpo.ua/v1/uk';
/** Типова філія з community-прикладів; zero-UUID теж працює для пошуку. */
const DEFAULT_BRANCH_ID = '1edb6b53-596c-6d06-b5f0-b5ff7ea46636';
const IMAGE_BASE = 'https://images.silpo.ua/products/300x300/webp';

type JsonRpcResult = {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  error?: { message?: string };
};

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
};

async function mcpCall(toolName: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const token = await getValidAccessToken();
  if (!token) throw new Error('Silpo not logged in');

  const res = await fetchWithTimeout(
    MCP_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    },
    20_000,
  );
  if (!res.ok) throw new Error(`MCP ${toolName} HTTP ${res.status}`);
  const json = (await res.json()) as JsonRpcResult;
  if (json.error) throw new Error(json.error.message ?? 'MCP error');
  if (json.result?.isError) {
    throw new Error(json.result.content?.find((c) => c.type === 'text')?.text ?? 'tool error');
  }
  if (json.result?.structuredContent != null) return json.result.structuredContent;
  const text = json.result?.content?.find((c) => c.type === 'text')?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return json.result ?? null;
}

function deepFind(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = deepFind(item, key);
      if (found != null && found !== '') return found;
    }
    return undefined;
  }
  const record = obj as Record<string, unknown>;
  if (record[key] != null && record[key] !== '') return record[key];
  for (const value of Object.values(record)) {
    const found = deepFind(value, key);
    if (found != null && found !== '') return found;
  }
  return undefined;
}

let cachedCatalogContext: Record<string, unknown> | null = null;
let catalogContextPromise: Promise<Record<string, unknown>> | null = null;

export function clearSilpoCatalogContextCache(): void {
  cachedCatalogContext = null;
  catalogContextPromise = null;
}

async function catalogContext(): Promise<Record<string, unknown>> {
  if (cachedCatalogContext) return cachedCatalogContext;
  if (catalogContextPromise) return catalogContextPromise;

  catalogContextPromise = (async () => {
    try {
      const mine = (await mcpCall('silpo_get_my_shopping_cart')) as Record<string, unknown> | null;
      const shoppingCartId = String(mine?.shoppingCartId ?? '');
      if (shoppingCartId && shoppingCartId !== 'undefined') {
        const cart = await mcpCall('silpo_get_shopping_cart_by_id', { shoppingCartId });
        const branchId = deepFind(cart, 'branchId');
        const deliveryType = deepFind(cart, 'deliveryType') ?? 'SelfPickup';
        const timeslot = (deepFind(cart, 'timeslot') ?? {}) as Record<string, unknown>;
        let timeslotStart = timeslot.start;
        let timeslotEnd = timeslot.end;
        if (branchId) {
          try {
            const slots = await mcpCall('silpo_get_time_slots', { branchId, deliveryType });
            const list = pickBestObjectArray(slots);
            const available = list.find(
              (s) => s && typeof s === 'object' && (s as { available?: boolean }).available !== false,
            ) as Record<string, unknown> | undefined;
            if (available) {
              timeslotStart = available.start ?? available.timeslotStart ?? timeslotStart;
              timeslotEnd = available.end ?? available.timeslotEnd ?? timeslotEnd;
            }
          } catch {
            // synthetic
          }
        }
        if (branchId && timeslotStart && timeslotEnd) {
          cachedCatalogContext = {
            branchId: String(branchId),
            deliveryType: String(deliveryType),
            timeslotStart: String(timeslotStart),
            timeslotEnd: String(timeslotEnd),
          };
          return cachedCatalogContext;
        }
      }
    } catch {
      // fall through
    }

    const branches = await mcpCall('silpo_list_branches', { hasPickup: true, limit: 5 });
    const list =
      branches && typeof branches === 'object' && Array.isArray((branches as { branches?: unknown[] }).branches)
        ? ((branches as { branches: unknown[] }).branches as Record<string, unknown>[])
        : (pickBestObjectArray(branches) as Record<string, unknown>[]);
    const branch = list[0];
    if (!branch) throw new Error('No Silpo branch for catalog');
    const branchId = String(branch.branchId ?? branch.id);
    const start = new Date();
    start.setUTCDate(start.getUTCDate() + 1);
    start.setUTCHours(10, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    let timeslotStart = start.toISOString();
    let timeslotEnd = end.toISOString();
    try {
      const slots = await mcpCall('silpo_get_time_slots', {
        branchId,
        deliveryType: 'SelfPickup',
      });
      const slotList = pickBestObjectArray(slots);
      const available = slotList.find(
        (s) => s && typeof s === 'object' && (s as { available?: boolean }).available !== false,
      ) as Record<string, unknown> | undefined;
      if (available?.start || available?.timeslotStart) {
        timeslotStart = String(available.timeslotStart ?? available.start);
        timeslotEnd = String(available.timeslotEnd ?? available.end ?? timeslotEnd);
      }
    } catch {
      // synthetic
    }

    cachedCatalogContext = {
      branchId,
      deliveryType: 'SelfPickup',
      timeslotStart,
      timeslotEnd,
    };
    return cachedCatalogContext;
  })();

  try {
    return await catalogContextPromise;
  } catch (e) {
    catalogContextPromise = null;
    cachedCatalogContext = null;
    throw e;
  }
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

function silpoImageUrl(icon: unknown): string | null {
  if (typeof icon !== 'string' || !icon.trim()) return null;
  if (/^https?:\/\//i.test(icon)) return icon;
  return `${IMAGE_BASE}/${icon.replace(/^\//, '')}`;
}

function mapProduct(row: unknown): SilpoCatalogHit | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const o = row as Record<string, unknown>;
  const name = String(o.title ?? o.name ?? o.productName ?? '').trim();
  if (!name) return null;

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
  const old =
    extractPriceCents({
      price: o.oldPrice ?? o.fullPrice ?? o.regularPrice ?? o.strikePrice,
    }) ??
    extractPriceCents({
      price: o.displayOldPrice,
    });
  // specialPrices type "every" = «кожна N-та за 0.19» — це НЕ shelf price пляшки.
  const special = Array.isArray(o.specialPrices) ? o.specialPrices[0] : null;
  const specialObj =
    special && typeof special === 'object' && !Array.isArray(special)
      ? (special as Record<string, unknown>)
      : null;
  const specialType = typeof specialObj?.type === 'string' ? specialObj.type : null;
  const promoCents = special ? extractPriceCents(special) : null;
  const useSpecialPromo =
    promoCents != null &&
    priceCents != null &&
    promoCents < priceCents &&
    specialType !== 'every' &&
    isPlausibleShelfPriceCents(promoCents, { lastPriceCents: priceCents });
  const now = useSpecialPromo ? promoCents : priceCents;
  const brandRaw =
    o.brandTitle ?? o.brand ?? o.brandName ?? o.trademark ?? o.producer ?? o.companyName;
  const brand =
    typeof brandRaw === 'string' && brandRaw.trim() && brandRaw.trim() !== 'Без ТМ'
      ? brandRaw.trim()
      : null;
  const pack = packFromSilpoRow(name, o);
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
  };
}

function acceptSilpoHit(query: string, mapped: SilpoCatalogHit | null): SilpoCatalogHit | null {
  if (!mapped) return null;
  if (
    !catalogHitAcceptable({
      queryName: query,
      hitName: mapped.name,
      hitBrand: mapped.brand,
      targetStore: 'silpo',
    })
  ) {
    return null;
  }
  return mapped;
}

function filterHits(query: string, rows: unknown[], limit: number): SilpoCatalogHit[] {
  const scored: { hit: SilpoCatalogHit; score: number }[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const hit = acceptSilpoHit(query, mapProduct(row));
    if (!hit) continue;
    const key = hit.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    scored.push({
      hit,
      score: scoreProductRelevance(query, hit.name).score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.hit);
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

/** Основний шлях: вітринний REST без OAuth. */
export async function searchSilpoEcom(query: string, limit = 8): Promise<SilpoCatalogHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (exclusiveStoreForName(q) === 'atb') return [];

  const queries = expandSearchQueries(q);
  const fetchLimit = Math.max(limit * 3, 16);
  const batches = await Promise.all(
    queries.slice(0, 4).map(async (sq) => {
      try {
        return await fetchSilpoEcomRaw(sq, fetchLimit);
      } catch {
        return [] as unknown[];
      }
    }),
  );
  return filterHits(q, batches.flat(), limit);
}

/** In-store promotions via MCP (потрібен логін). */
export async function fetchSilpoPromotionProducts(limit = 80): Promise<SilpoCatalogHit[]> {
  try {
    const ctx = await catalogContext();
    const data = await mcpCall('silpo_get_promotions', { ...ctx, limit });
    const rows = pickBestObjectArray(data);
    return rows.map(mapProduct).filter(Boolean) as SilpoCatalogHit[];
  } catch {
    return [];
  }
}

/**
 * Batch через ecom API (паралельно, без логіну).
 * MCP більше не блокує «Часто купую».
 */
export async function lookupSilpoVariantsBatch(
  queries: string[],
  limitPerQuery = 6,
): Promise<Map<string, SilpoCatalogHit[]>> {
  const out = new Map<string, SilpoCatalogHit[]>();
  const unique: string[] = [];
  const seenQ = new Set<string>();
  for (const q of queries) {
    const t = q.trim();
    if (!t || seenQ.has(t)) continue;
    seenQ.add(t);
    unique.push(t);
  }

  const queue = [...unique];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const q = queue.shift();
      if (!q) return;
      try {
        out.set(q, await searchSilpoEcom(q, limitPerQuery));
      } catch {
        out.set(q, []);
      }
    }
  });
  await Promise.all(workers);
  return out;
}

export async function lookupSilpoVariants(query: string, limit = 8): Promise<SilpoCatalogHit[]> {
  if (exclusiveStoreForName(query) === 'atb') return [];
  try {
    return await searchSilpoEcom(query, limit);
  } catch {
    return [];
  }
}

export async function lookupSilpoPrice(query: string): Promise<SilpoCatalogHit | null> {
  const hits = await lookupSilpoVariants(query, 1);
  return hits[0] ?? null;
}
