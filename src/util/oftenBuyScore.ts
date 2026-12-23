export type OftenBuyScoreInput = {
  receipt_count: number;
  buy_count: number;
  last_bought_at: string | null;
  /** @deprecated use bookmarked_at */
  pinned_at?: string | null;
  bookmarked_at?: string | null;
  starred_at?: string | null;
};

/** Higher = more relevant for «часто купую» auto ranking. */
export function oftenBuyScore(item: OftenBuyScoreInput, nowMs = Date.now()): number {
  const receipts = Number(item.receipt_count) || 0;
  const buys = Number(item.buy_count) || 0;
  let recency = 0.35;
  if (item.last_bought_at) {
    const ts = Date.parse(item.last_bought_at);
    if (Number.isFinite(ts)) {
      const days = Math.max(0, (nowMs - ts) / 86_400_000);
      // ~90-day half-life: recent purchases stay near the top
      recency = Math.exp(-days / 90);
    }
  }
  return receipts * 3 + buys + recency * 12;
}

function bookmarkTs(item: OftenBuyScoreInput): string | null {
  return item.bookmarked_at ?? item.pinned_at ?? null;
}

/** Bookmarks first, then frequency/recency score. */
export function compareOftenBuy(
  a: OftenBuyScoreInput,
  b: OftenBuyScoreInput,
  nowMs = Date.now(),
): number {
  const ab = bookmarkTs(a);
  const bb = bookmarkTs(b);
  const aBm = ab ? 1 : 0;
  const bBm = bb ? 1 : 0;
  if (aBm !== bBm) return bBm - aBm;
  if (ab && bb && ab !== bb) {
    return ab < bb ? 1 : -1;
  }
  const scoreDiff = oftenBuyScore(b, nowMs) - oftenBuyScore(a, nowMs);
  if (scoreDiff !== 0) return scoreDiff;
  return 0;
}
