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
};

/** Rebuild often-buy table from all receipt_items. */
export async function rebuildItemStats(): Promise<number> {
  const db = await getDb();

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
      await db.runAsync(
        `INSERT INTO item_stats
          (norm_name, display_name, buy_count, receipt_count, last_bought_at, last_price_cents, silpo_count, atb_count, product_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        norm,
        acc.display,
        Math.round(acc.buyCount * 100) / 100,
        acc.receipts.size,
        acc.lastBought,
        acc.lastPrice,
        acc.silpo,
        acc.atb,
        productKey,
      );
    }
  });

  return map.size;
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
