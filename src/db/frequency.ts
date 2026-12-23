import { compareOftenBuy, oftenBuyScore } from '../util/oftenBuyScore';
import { getDb } from './database';

/** Normalize product names for frequency / promo matching. */
export function normalizeItemName(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[''`]/g, '')
    .replace(/[^a-zа-яіїєґ0-9\s]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Skip checkout noise (bags, etc.) from often-buy / proposals. */
export function isJunkItemName(name: string): boolean {
  const n = normalizeItemName(name);
  if (!n) return true;
  if (/^(пакет|пакетик|пакети|торба|сумка|пакет\s*майка|майка)(\s|$)/i.test(n)) return true;
  if (n === 'пакет' || n.startsWith('пакет ') || n.endsWith(' пакет')) return true;
  if (/пакет\s*(майка|поліетилен|поліетиленовий)/i.test(n)) return true;
  return false;
}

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
  /** @deprecated migrated to starred_at */
  pinned_at: string | null;
  starred_at: string | null;
  bookmarked_at: string | null;
  hidden_from_often_at: string | null;
};

type UserFlags = {
  starred_at: string | null;
  bookmarked_at: string | null;
  hidden_from_often_at: string | null;
};

/** Rebuild stats from receipts. Preserves star / bookmark / hidden flags. */
export async function rebuildItemStats(): Promise<number> {
  const db = await getDb();

  const flags = await db.getAllAsync<{
    norm_name: string;
    starred_at: string | null;
    bookmarked_at: string | null;
    hidden_from_often_at: string | null;
    pinned_at: string | null;
  }>(
    `SELECT norm_name, starred_at, bookmarked_at, hidden_from_often_at, pinned_at
     FROM item_stats`,
  );
  const flagMap = new Map<string, UserFlags>();
  for (const f of flags) {
    flagMap.set(f.norm_name, {
      starred_at: f.starred_at ?? f.pinned_at ?? null,
      bookmarked_at: f.bookmarked_at,
      hidden_from_often_at: f.hidden_from_often_at,
    });
  }

  const rows = await db.getAllAsync<{
    name: string;
    product_key: string | null;
    unit_price_cents: number | null;
    qty: number | null;
    bought_at: string | null;
    store: string;
  }>(
    `SELECT i.name, i.product_key, i.unit_price_cents, i.qty, r.bought_at, r.store
     FROM receipt_items i
     JOIN receipts r ON r.id = i.receipt_id`,
  );

  type Acc = {
    display: string;
    buyCount: number;
    receipts: Set<string>;
    lastBought: string | null;
    lastPrice: number | null;
    silpo: number;
    atb: number;
    keyCounts: Map<string, number>;
  };

  const map = new Map<string, Acc>();

  for (const row of rows) {
    if (isJunkItemName(row.name)) continue;
    const norm = normalizeItemName(row.name);
    if (!norm || norm.length < 2) continue;
    const qty = row.qty != null && row.qty > 0 ? row.qty : 1;
    let acc = map.get(norm);
    if (!acc) {
      acc = {
        display: row.name.trim(),
        buyCount: 0,
        receipts: new Set(),
        lastBought: null,
        lastPrice: null,
        silpo: 0,
        atb: 0,
        keyCounts: new Map(),
      };
      map.set(norm, acc);
    }
    acc.buyCount += qty;
    acc.receipts.add(`${row.store}:${row.bought_at ?? ''}:${row.name}`);
    if (row.store === 'silpo') acc.silpo += 1;
    if (row.store === 'atb') acc.atb += 1;
    if (row.product_key) {
      acc.keyCounts.set(row.product_key, (acc.keyCounts.get(row.product_key) ?? 0) + 1);
    }
    if (row.bought_at && (!acc.lastBought || row.bought_at > acc.lastBought)) {
      acc.lastBought = row.bought_at;
      if (row.unit_price_cents != null) acc.lastPrice = row.unit_price_cents;
    } else if (acc.lastPrice == null && row.unit_price_cents != null) {
      acc.lastPrice = row.unit_price_cents;
    }
  }

  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM item_stats');
    for (const [norm, acc] of map) {
      let productKey: string | null = null;
      let best = 0;
      for (const [k, n] of acc.keyCounts) {
        if (n > best) {
          best = n;
          productKey = k;
        }
      }
      const f = flagMap.get(norm);
      await db.runAsync(
        `INSERT INTO item_stats
          (norm_name, display_name, buy_count, receipt_count, last_bought_at, last_price_cents,
           silpo_count, atb_count, product_key, pinned_at, starred_at, bookmarked_at, hidden_from_often_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        norm,
        acc.display,
        Math.round(acc.buyCount * 100) / 100,
        acc.receipts.size,
        acc.lastBought,
        acc.lastPrice,
        acc.silpo,
        acc.atb,
        productKey,
        f?.starred_at ?? null,
        f?.bookmarked_at ?? null,
        f?.hidden_from_often_at ?? null,
      );
    }
  });

  return map.size;
}

function sortOftenBuy(rows: ItemStat[]): ItemStat[] {
  const now = Date.now();
  return [...rows].sort((a, b) => {
    const byScore = compareOftenBuy(a, b, now);
    if (byScore !== 0) return byScore;
    return a.display_name.localeCompare(b.display_name, 'uk');
  });
}

function sortByScoreOnly(rows: ItemStat[]): ItemStat[] {
  const now = Date.now();
  return [...rows].sort((a, b) => {
    const d = oftenBuyScore(b, now) - oftenBuyScore(a, now);
    if (d !== 0) return d;
    return a.display_name.localeCompare(b.display_name, 'uk');
  });
}

async function loadAllStats(): Promise<ItemStat[]> {
  const db = await getDb();
  return db.getAllAsync<ItemStat>(`SELECT * FROM item_stats`);
}

/**
 * Часто купую: auto top by frequency (excluding hidden) ∪ starred.
 * Sorted: bookmarks first, then score.
 */
export async function listOftenBuyItems(autoLimit = 40): Promise<ItemStat[]> {
  const rows = (await loadAllStats()).filter((r) => !isJunkItemName(r.display_name));
  const starred = rows.filter((r) => r.starred_at);
  const autoPool = sortByScoreOnly(rows.filter((r) => !r.hidden_from_often_at && !r.starred_at));
  const auto = autoPool.slice(0, autoLimit);
  const byNorm = new Map<string, ItemStat>();
  for (const r of auto) byNorm.set(r.norm_name, r);
  for (const r of starred) byNorm.set(r.norm_name, r);
  return sortOftenBuy([...byNorm.values()]);
}

/** @deprecated use listOftenBuyItems */
export async function listTopItems(limit = 80): Promise<ItemStat[]> {
  return listOftenBuyItems(limit);
}

export async function listItemStats(limit = 200): Promise<ItemStat[]> {
  const rows = (await loadAllStats()).filter((r) => !isJunkItemName(r.display_name));
  return sortOftenBuy(rows).slice(0, limit);
}

/** Full purchase history for «Мої товари». */
export async function listAllItems(): Promise<ItemStat[]> {
  const rows = (await loadAllStats()).filter((r) => !isJunkItemName(r.display_name));
  return sortOftenBuy(rows);
}

/** Star from «Мої товари» → include in Часто купую. */
export async function toggleItemStar(normName: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ starred_at: string | null }>(
    `SELECT starred_at FROM item_stats WHERE norm_name = ?`,
    normName,
  );
  if (!row) return false;
  if (row.starred_at) {
    await db.runAsync(
      `UPDATE item_stats SET starred_at = NULL, bookmarked_at = NULL WHERE norm_name = ?`,
      normName,
    );
    return false;
  }
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE item_stats SET starred_at = ?, hidden_from_often_at = NULL WHERE norm_name = ?`,
    now,
    normName,
  );
  return true;
}

/** Bookmark → float to top of Часто купую. */
export async function toggleItemBookmark(normName: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ bookmarked_at: string | null }>(
    `SELECT bookmarked_at FROM item_stats WHERE norm_name = ?`,
    normName,
  );
  if (!row) return false;
  const next = row.bookmarked_at ? null : new Date().toISOString();
  await db.runAsync(`UPDATE item_stats SET bookmarked_at = ? WHERE norm_name = ?`, next, normName);
  return next != null;
}

/** Remove from Часто купую (hide auto + clear star/bookmark). */
export async function removeFromOftenBuy(normName: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE item_stats
     SET starred_at = NULL, bookmarked_at = NULL, hidden_from_often_at = ?, pinned_at = NULL
     WHERE norm_name = ?`,
    now,
    normName,
  );
}
