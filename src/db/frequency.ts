import { singleFlight } from '../util/singleFlight';
import { getDb, withWriteTransaction } from './database';
import { parseBoughtAt } from './insightsMath';

/** Normalize product names for frequency / promo matching. */
export function normalizeItemName(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’ʼ‘`´]/g, '')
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

export async function listTopItems(limit = 80): Promise<ItemStat[]> {
  const db = await getDb();
  return db.getAllAsync<ItemStat>(
    `SELECT * FROM item_stats
     ORDER BY receipt_count DESC, buy_count DESC, display_name ASC
     LIMIT ?`,
    limit,
  );
}

export async function listItemStats(limit = 200): Promise<ItemStat[]> {
  const db = await getDb();
  return db.getAllAsync<ItemStat>(
    `SELECT * FROM item_stats ORDER BY receipt_count DESC, buy_count DESC LIMIT ?`,
    limit,
  );
}
