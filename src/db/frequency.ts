import { compareOftenBuy, oftenBuyScore } from '../util/oftenBuyScore';
import { singleFlight } from '../util/singleFlight';
import { isJunkItemName, normalizeItemName } from '../util/itemName';
import { getDb, withWriteLock, withWriteTransaction } from './database';
import { parseBoughtAt } from './insightsMath';

export { isJunkItemName, normalizeItemName } from '../util/itemName';

export type ItemStat = {
  id: number;
  norm_name: string;
  display_name: string;
  buy_count: number;
  receipt_count: number;
  last_bought_at: string | null;
  last_price_cents: number | null;
  silpo_count: number;
  atb_count: number;
  product_key: string | null;
  /** From `item_flags` (user choices; survive stats rebuilds). */
  starred_at: string | null;
  bookmarked_at: string | null;
  hidden_from_often_at: string | null;
};

/** Rebuild often-buy table from all receipt_items. Concurrent calls share one run. */
export function rebuildItemStats(): Promise<number> {
  return singleFlight('item-stats', rebuild);
}

type Acc = {
  display: string;
  buyCount: number;
  receipts: Set<number>;
  silpo: Set<number>;
  atb: Set<number>;
  lastBought: string | null;
  lastTime: number;
  lastPrice: number | null;
  keyCounts: Map<string, number>;
};

async function rebuild(): Promise<number> {
  return withWriteTransaction(async (txn) => {
    // Delete first: takes the write lock before reading.
    await txn.execAsync('DELETE FROM item_stats');

    const rows = await txn.getAllAsync<{
      name: string;
      product_key: string | null;
      unit_price_cents: number | null;
      qty: number | null;
      receipt_id: number;
      bought_at: string | null;
      store: string;
    }>(
      `SELECT i.name, i.product_key, i.unit_price_cents, i.qty, i.receipt_id, r.bought_at, r.store
       FROM receipt_items i
       JOIN receipts r ON r.id = i.receipt_id`,
    );

    const map = new Map<string, Acc>();

    for (const row of rows) {
      if (isJunkItemName(row.name)) continue;
      const norm = normalizeItemName(row.name);
      if (!norm || norm.length < 2) continue;
      if (row.qty != null && row.qty < 0) continue; // a return, not a purchase
      const qty = row.qty != null && row.qty > 0 ? row.qty : 1;
      let acc = map.get(norm);
      if (!acc) {
        acc = {
          display: row.name.trim(),
          buyCount: 0,
          receipts: new Set(),
          silpo: new Set(),
          atb: new Set(),
          lastBought: null,
          lastTime: -Infinity,
          lastPrice: null,
          keyCounts: new Map(),
        };
        map.set(norm, acc);
      }
      acc.buyCount += qty;
      acc.receipts.add(row.receipt_id);
      if (row.store === 'silpo') acc.silpo.add(row.receipt_id);
      if (row.store === 'atb') acc.atb.add(row.receipt_id);
      if (row.product_key) {
        acc.keyCounts.set(row.product_key, (acc.keyCounts.get(row.product_key) ?? 0) + 1);
      }
      // Stores write dates in different formats, so compare parsed times, not strings.
      const time = parseBoughtAt(row.bought_at)?.time;
      if (time != null && time > acc.lastTime) {
        acc.lastTime = time;
        acc.lastBought = row.bought_at;
        if (row.unit_price_cents != null) acc.lastPrice = row.unit_price_cents;
      } else if (acc.lastPrice == null && row.unit_price_cents != null) {
        acc.lastPrice = row.unit_price_cents;
      }
    }

    const statement = await txn.prepareAsync(
      `INSERT INTO item_stats
        (norm_name, display_name, buy_count, receipt_count, last_bought_at, last_price_cents, silpo_count, atb_count, product_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    try {
      for (const [norm, acc] of map) {
        let productKey: string | null = null;
        let best = 0;
        for (const [k, n] of acc.keyCounts) {
          if (n > best) {
            best = n;
            productKey = k;
          }
        }
        await statement.executeAsync(
          norm,
          acc.display,
          Math.round(acc.buyCount * 100) / 100,
          acc.receipts.size,
          acc.lastBought,
          acc.lastPrice,
          acc.silpo.size,
          acc.atb.size,
          productKey,
        );
      }
    } finally {
      await statement.finalizeAsync();
    }

    return map.size;
  });
}

const STATS_SELECT = `
  SELECT s.id, s.norm_name, s.display_name, s.buy_count, s.receipt_count, s.last_bought_at,
         s.last_price_cents, s.silpo_count, s.atb_count, s.product_key,
         f.starred_at, f.bookmarked_at, f.hidden_from_often_at
  FROM item_stats s
  LEFT JOIN item_flags f ON f.norm_name = s.norm_name`;

async function loadAllStats(): Promise<ItemStat[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ItemStat>(STATS_SELECT);
  return rows.filter((r) => !isJunkItemName(r.display_name));
}

function sortOftenBuy(rows: ItemStat[]): ItemStat[] {
  const now = Date.now();
  return [...rows].sort((a, b) => compareOftenBuy(a, b, now));
}

/**
 * «Часто купую»: auto top by score (excluding hidden and starred) ∪ starred.
 * Sorted: bookmarks first, then score.
 */
export async function listOftenBuyItems(autoLimit = 40): Promise<ItemStat[]> {
  const rows = await loadAllStats();
  const now = Date.now();
  const auto = rows
    .filter((r) => !r.hidden_from_often_at && !r.starred_at)
    .map((r) => ({ r, score: oftenBuyScore(r, now) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, autoLimit)
    .map((x) => x.r);
  return sortOftenBuy([...auto, ...rows.filter((r) => r.starred_at)]);
}

/** @deprecated use listOftenBuyItems */
export function listTopItems(limit = 80): Promise<ItemStat[]> {
  return listOftenBuyItems(limit);
}

/** Matcher input: every non-junk item, best first (bookmarks, then score). */
export async function listItemStats(limit = 200): Promise<ItemStat[]> {
  return sortOftenBuy(await loadAllStats()).slice(0, limit);
}

/** Full purchase history for «Мої товари». */
export async function listAllItems(): Promise<ItemStat[]> {
  return sortOftenBuy(await loadAllStats());
}

type FlagPatch = Partial<Pick<ItemStat, 'starred_at' | 'bookmarked_at' | 'hidden_from_often_at'>>;

async function patchFlags(normName: string, patch: (cur: FlagPatch) => FlagPatch): Promise<FlagPatch> {
  return withWriteLock(async () => {
    const db = await getDb();
    const cur =
      (await db.getFirstAsync<FlagPatch>(
        `SELECT starred_at, bookmarked_at, hidden_from_often_at FROM item_flags WHERE norm_name = ?`,
        normName,
      )) ?? {};
    const next = { ...cur, ...patch(cur) };
    await db.runAsync(
      `INSERT INTO item_flags (norm_name, starred_at, bookmarked_at, hidden_from_often_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(norm_name) DO UPDATE SET
         starred_at = excluded.starred_at,
         bookmarked_at = excluded.bookmarked_at,
         hidden_from_often_at = excluded.hidden_from_often_at`,
      normName,
      next.starred_at ?? null,
      next.bookmarked_at ?? null,
      next.hidden_from_often_at ?? null,
    );
    return next;
  });
}

/** Star (from «Мої товари») → always in «Часто купую». Returns the new starred state. */
export async function toggleItemStar(normName: string): Promise<boolean> {
  const next = await patchFlags(normName, (cur) =>
    cur.starred_at
      ? { starred_at: null, bookmarked_at: null }
      : { starred_at: new Date().toISOString(), hidden_from_often_at: null },
  );
  return Boolean(next.starred_at);
}

/** Bookmark → float to the top of «Часто купую». Returns the new bookmarked state. */
export async function toggleItemBookmark(normName: string): Promise<boolean> {
  const next = await patchFlags(normName, (cur) => ({
    bookmarked_at: cur.bookmarked_at ? null : new Date().toISOString(),
  }));
  return Boolean(next.bookmarked_at);
}

/** Remove from «Часто купую»: hide from the auto list and clear star + bookmark. */
export async function removeFromOftenBuy(normName: string): Promise<void> {
  await patchFlags(normName, () => ({
    starred_at: null,
    bookmarked_at: null,
    hidden_from_often_at: new Date().toISOString(),
  }));
}
