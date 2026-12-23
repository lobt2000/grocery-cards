import { normalizeItemName } from '../db/frequency';
import { scoreProductRelevance } from './productRelevance';

export function collectProductKeys(raw: unknown): string[] {
  const out = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (depth > 5 || node == null) return;
    if (Array.isArray(node)) {
      for (const x of node) visit(x, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    for (const key of [
      'lagerId',
      'LagerId',
      'productKey',
      'productId',
      'productCode',
      'barcode',
      'bar',
      'ean',
      'externalProductId',
      'id',
    ]) {
      const v = o[key];
      if (typeof v === 'string' && v.trim() && v !== 'undefined') out.add(v.trim());
      if (typeof v === 'number' && Number.isFinite(v)) out.add(String(v));
    }
    for (const v of Object.values(o)) {
      if (v && typeof v === 'object') visit(v, depth + 1);
    }
  };
  visit(raw, 0);
  return Array.from(out);
}

export function extractPriceCents(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  // displayPrice last: Silpo often puts ₴/100г there (e.g. 0.19), not shelf price.
  const candidates = [
    o.price,
    o.newPrice,
    o.cardPrice,
    o.promoPrice,
    o.specialPrice,
    o.salePrice,
    o.oldPrice,
    o.displayPrice,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) {
      // catalog prices are UAH
      return Math.round(c * 100);
    }
    if (typeof c === 'string' && c.trim()) {
      const n = Number(c.replace(',', '.').replace(/[^\d.-]/g, ''));
      if (!Number.isNaN(n) && n > 0) return Math.round(n * 100);
    }
  }
  return null;
}

/**
 * Reject nonsense shelf prices (e.g. 0.19 ₴ water from ₴/100г misread as bottle price).
 * By-weight ₴/кг can be low; only apply the absolute floor to piece goods.
 */
export function isPlausibleShelfPriceCents(
  priceCents: number | null | undefined,
  opts?: { lastPriceCents?: number | null; byWeight?: boolean },
): boolean {
  if (priceCents == null || !Number.isFinite(priceCents) || priceCents <= 0) return false;
  if (!opts?.byWeight && priceCents < 100) return false; // < 1 ₴
  const last = opts?.lastPriceCents;
  if (last != null && last > 0 && !opts?.byWeight && priceCents < last * 0.15) {
    return false;
  }
  return true;
}

function tokens(s: string): string[] {
  return normalizeItemName(s)
    .split(' ')
    .filter((t) => t.length >= 3);
}

/** True when catalog/offer prices show a real discount (was > now). */
export function hasSalePrice(
  priceCents: number | null | undefined,
  oldPriceCents: number | null | undefined,
): boolean {
  return priceCents != null && oldPriceCents != null && oldPriceCents > priceCents;
}

/**
 * Score how well an offer matches an often-bought item.
 * Prefer product_key / lagerId / barcode (1000+); balanced name is fallback.
 */
export function scoreOfferMatch(
  item: { norm_name: string; display_name: string; product_key: string | null; receipt_count: number },
  offer: { title: string; productKeys?: string[] },
): number {
  const keys = offer.productKeys ?? [];
  if (item.product_key) {
    const want = item.product_key.trim();
    if (keys.some((k) => k === want || k.endsWith(`:${want}`) || want.endsWith(`:${k}`))) {
      return 1000 + item.receipt_count;
    }
  }

  const offerNorm = normalizeItemName(offer.title);
  if (!offerNorm) return 0;

  // UA grocery relevance: відсікає «банан»→пюре, філе→вʼялене, тип газації тощо
  const rel = scoreProductRelevance(item.display_name || item.norm_name, offer.title);
  if (!rel.ok) return 0;

  const itemTok = tokens(item.display_name);
  const offerTok = new Set(tokens(offer.title));
  let hit = 0;
  for (const t of itemTok) {
    if (offerTok.has(t)) hit += 1;
  }
  return rel.score + item.receipt_count + hit * 3;
}
