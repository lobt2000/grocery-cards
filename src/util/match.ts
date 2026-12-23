import { scoreProductRelevance } from './productRelevance';

const KEY_FIELDS = [
  'lagerId',
  'LagerId',
  'productKey',
  'productId',
  'productCode',
  'barcode',
  'bar',
  'ean',
  'externalProductId',
] as const;

/**
 * Ключі товару з сирого JSON. Узагальнений `id` беремо лише з верхнього рівня
 * (вкладені id — це купон/категорія/акція); для персональних пропозицій — `includeId: false`.
 */
export function collectProductKeys(raw: unknown, opts?: { includeId?: boolean }): string[] {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string' && v.trim() && v !== 'undefined') out.add(v.trim());
    if (typeof v === 'number' && Number.isFinite(v)) out.add(String(v));
  };
  const visit = (node: unknown, depth: number) => {
    if (depth > 5 || node == null) return;
    if (Array.isArray(node)) {
      for (const x of node) visit(x, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    for (const key of KEY_FIELDS) add(o[key]);
    if (depth === 0 && opts?.includeId !== false) add(o.id);
    for (const v of Object.values(o)) {
      if (v && typeof v === 'object') visit(v, depth + 1);
    }
  };
  visit(raw, 0);
  return Array.from(out);
}

/** Найбільша правдоподібна знижка; менше — це вже інша одиниця (₴/100 г замість ₴/кг = 1/10). */
const MIN_DISCOUNT_RATIO = 0.2;

function toCents(c: unknown): number | null {
  // catalog prices are UAH
  if (typeof c === 'number' && Number.isFinite(c) && c > 0) return Math.round(c * 100);
  if (typeof c === 'string' && c.trim()) {
    const n = Number(c.replace(',', '.').replace(/[^\d.-]/g, ''));
    if (!Number.isNaN(n) && n > 0) return Math.round(n * 100);
  }
  return null;
}

export function extractPriceCents(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const base = toCents(o.price);
  if (base != null) {
    // Промо/картка поруч із `price` перемагає, лише якщо вона в тій самій одиниці
    const discounts = [o.newPrice, o.cardPrice, o.promoPrice, o.specialPrice, o.salePrice]
      .map(toCents)
      .filter((c): c is number => c != null && c < base && c >= base * MIN_DISCOUNT_RATIO);
    return discounts.length ? Math.min(...discounts) : base;
  }
  for (const c of [o.newPrice, o.cardPrice, o.promoPrice, o.specialPrice, o.salePrice, o.oldPrice]) {
    const cents = toCents(c);
    if (cents != null) return cents;
  }
  // Last resort: Silpo often puts ₴/100 г here (water 0.19), not the shelf price.
  return toCents(o.displayPrice);
}

/** Below this share of the last paid price a shelf price is a unit mix-up, not a discount. */
const MIN_LAST_PRICE_RATIO = 0.15;

/**
 * Rejects nonsense shelf prices (0.19 ₴ water). Weighted goods are compared in ₴/кг against a
 * receipt price of unknown unit, so both floors apply to piece goods only.
 */
export function isPlausibleShelfPriceCents(
  priceCents: number | null | undefined,
  opts?: { lastPriceCents?: number | null; byWeight?: boolean },
): boolean {
  if (priceCents == null || !Number.isFinite(priceCents) || priceCents <= 0) return false;
  if (opts?.byWeight) return true;
  if (priceCents < 100) return false;
  const last = opts?.lastPriceCents;
  return !(last != null && last > 0 && priceCents < last * MIN_LAST_PRICE_RATIO);
}

/** True when catalog/offer prices show a real discount (was > now). */
export function hasSalePrice(
  priceCents: number | null | undefined,
  oldPriceCents: number | null | undefined,
): boolean {
  return priceCents != null && oldPriceCents != null && oldPriceCents > priceCents;
}

/** EAN/UPC спільні для мереж; короткі lagerId / productId — ні. */
const BARCODE_RE = /^\d{8,14}$/;

export function productKeyMatches(
  item: { product_key: string | null; silpo_count?: number; atb_count?: number },
  keys: readonly string[],
  store?: 'silpo' | 'atb',
): boolean {
  const want = item.product_key?.trim();
  if (!want || !keys.length) return false;
  if (store && !BARCODE_RE.test(want)) {
    const boughtThere = store === 'silpo' ? item.silpo_count : item.atb_count;
    if (boughtThere === 0) return false;
  }
  return keys.some((k) => k === want || k.endsWith(`:${want}`) || want.endsWith(`:${k}`));
}

/**
 * Score how well an offer matches an often-bought item.
 * Prefer product_key / lagerId / barcode (1000+); gated name similarity is fallback.
 */
export function scoreOfferMatch(
  item: {
    norm_name: string;
    display_name: string;
    product_key: string | null;
    receipt_count: number;
    silpo_count?: number;
    atb_count?: number;
  },
  offer: { title: string; productKeys?: string[]; store?: 'silpo' | 'atb' },
): number {
  if (productKeyMatches(item, offer.productKeys ?? [], offer.store)) {
    return 1000 + item.receipt_count;
  }
  const rel = scoreProductRelevance(item.display_name || item.norm_name, offer.title);
  return rel.ok ? rel.score + item.receipt_count : 0;
}
