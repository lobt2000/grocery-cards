import { parseBoughtAt } from '../db/insightsMath';

export type OftenBuyScoreInput = {
  receipt_count: number;
  buy_count: number;
  last_bought_at: string | null;
  bookmarked_at?: string | null;
};

const DAY_MS = 86_400_000;
/** ~90-day decay: recent purchases stay near the top. */
const RECENCY_DAYS = 90;

/** Higher = more relevant for «Часто купую» auto ranking (frequency + recency). */
export function oftenBuyScore(item: OftenBuyScoreInput, nowMs = Date.now()): number {
  const receipts = Number(item.receipt_count) || 0;
  const buys = Number(item.buy_count) || 0;
  // Stores write dates in different formats — parse like the rest of the data layer.
  const time = parseBoughtAt(item.last_bought_at)?.time;
  const recency =
    time != null ? Math.exp(-Math.max(0, (nowMs - time) / DAY_MS) / RECENCY_DAYS) : 0.35;
  return receipts * 3 + buys + recency * 12;
}

/** Bookmarks first (newest bookmark first), then score, then name. */
export function compareOftenBuy(
  a: OftenBuyScoreInput & { display_name?: string },
  b: OftenBuyScoreInput & { display_name?: string },
  nowMs = Date.now(),
): number {
  const ab = a.bookmarked_at ?? null;
  const bb = b.bookmarked_at ?? null;
  if (Boolean(ab) !== Boolean(bb)) return ab ? -1 : 1;
  if (ab && bb && ab !== bb) return ab < bb ? 1 : -1;
  const diff = oftenBuyScore(b, nowMs) - oftenBuyScore(a, nowMs);
  if (diff !== 0) return diff;
  return (a.display_name ?? '').localeCompare(b.display_name ?? '', 'uk');
}
