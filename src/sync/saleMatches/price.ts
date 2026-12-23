import { parseProductName } from '../../util/productName';
import type { StoreId } from './types';

/** Ціна з одиницею: для вагового `cents` — це вже ₴/кг. */
export type Quote = {
  cents: number;
  byWeight: boolean;
  sizeG: number | null;
  count: number | null;
};

export function quoteOf(
  title: string,
  priceCents: number | null,
  byWeight: boolean,
  pricePerKgCents: number | null,
): Quote | null {
  const cents = byWeight && pricePerKgCents != null ? pricePerKgCents : priceCents;
  if (cents == null) return null;
  const p = parseProductName(title);
  return { cents, byWeight, sizeG: byWeight ? null : (p.volumeMl ?? p.weightG), count: p.count };
}

function perKg(q: Quote): number | null {
  if (q.byWeight) return q.cents;
  return q.sizeG ? (q.cents * 1000) / q.sizeG : null;
}

/** <0 — `a` дешевше; null — одиниці непорівнювані (₴/кг проти ₴/уп. без ваги). */
export function compareQuotes(a: Quote, b: Quote): number | null {
  const ak = perKg(a);
  const bk = perKg(b);
  if (ak != null && bk != null) return ak - bk;
  if (a.byWeight || b.byWeight) return null;
  if (a.count && b.count) return a.cents / a.count - b.cents / b.count;
  return a.cents - b.cents;
}

export function pickBestShop(silpo: Quote | null, atb: Quote | null): StoreId | null {
  if (silpo && atb) {
    const diff = compareQuotes(silpo, atb);
    if (diff == null) return null;
    return diff > 0 ? 'atb' : 'silpo';
  }
  if (silpo) return 'silpo';
  return atb ? 'atb' : null;
}

/** Кандидати, близькі за схожістю до найкращого, впорядковуються за ціною за одиницю. */
const SCORE_WINDOW = 5;

export function pickByScoreThenPrice<T extends { score: number; quote: Quote | null }>(
  candidates: readonly T[],
): T | undefined {
  if (!candidates.length) return undefined;
  const top = Math.max(...candidates.map((c) => c.score));
  return candidates
    .filter((c) => c.score >= top - SCORE_WINDOW)
    .reduce((best, c) => {
      if (!c.quote) return best;
      if (!best.quote) return c;
      const diff = compareQuotes(c.quote, best.quote);
      if (diff == null) return c.score > best.score ? c : best;
      return diff < 0 || (diff === 0 && c.score > best.score) ? c : best;
    });
}
