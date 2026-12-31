/** Read-only analytics over local receipts. The math lives in `insightsMath.ts`. */
import { getDb, type StoreId } from './database';
import { isJunkItemName, normalizeItemName } from './frequency';
import {
  monthlySpend,
  parseBoughtAt,
  personalInflation,
  predictPurchases,
  priceHistory,
  usualBasket,
  type BasketItem,
  type MonthlySpend,
  type PersonalInflation,
  type PredictionOptions,
  type PricePoint,
  type PurchasePrediction,
  type PurchaseRow,
  type ReceiptSpendRow,
} from './insightsMath';

export { RUNNING_LOW_RATIO } from './insightsMath';
export type {
  BasketItem,
  GapMethod,
  InflationItem,
  LastPrice,
  MonthlySpend,
  PersonalInflation,
  PredictionOptions,
  PricePoint,
  PurchasePrediction,
} from './insightsMath';

/**
 * Names are normalized and dates come in mixed formats, so grouping and date
 * filtering happen in TS rather than SQL.
 */
async function loadPurchases(): Promise<PurchaseRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    name: string;
    qty: number | null;
    unit_price_cents: number | null;
    receipt_id: number;
    store: StoreId;
    bought_at: string;
  }>(
    `SELECT i.name, i.qty, i.unit_price_cents, i.receipt_id, r.store, r.bought_at
     FROM receipt_items i
     JOIN receipts r ON r.id = i.receipt_id
     WHERE r.bought_at IS NOT NULL`,
  );

  const out: PurchaseRow[] = [];
  for (const row of rows) {
    if (isJunkItemName(row.name)) continue;
    if (row.qty != null && row.qty < 0) continue; // a return, not a purchase
    const name = normalizeItemName(row.name);
    const when = parseBoughtAt(row.bought_at);
    if (name.length < 2 || !when) continue;
    out.push({
      name,
      displayName: row.name.trim(),
      receiptId: row.receipt_id,
      store: row.store,
      day: when.day,
      time: when.time,
      boughtAt: row.bought_at,
      qty: row.qty != null && row.qty > 0 ? row.qty : 1,
      unitPriceCents: row.unit_price_cents,
    });
  }
  return out;
}

/** All priced/unpriced purchase lines with parsed days (for the monthly summary). */
export function getPurchaseRows(): Promise<PurchaseRow[]> {
  return loadPurchases();
}

export async function getPurchasePredictions(
  opts?: PredictionOptions,
): Promise<PurchasePrediction[]> {
  return predictPurchases(await loadPurchases(), opts);
}

export async function getPriceHistory(normalizedName: string): Promise<PricePoint[]> {
  const key = normalizeItemName(normalizedName);
  return priceHistory((await loadPurchases()).filter((r) => r.name === key));
}

export async function getPersonalInflation(months: number): Promise<PersonalInflation> {
  return personalInflation(await loadPurchases(), months);
}

export async function getMonthlySpend(months: number): Promise<MonthlySpend[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ReceiptSpendRow>(
    `SELECT store, bought_at AS boughtAt, total_cents AS totalCents FROM receipts`,
  );
  return monthlySpend(rows, months);
}

export async function getUsualBasket(limit: number): Promise<BasketItem[]> {
  return usualBasket(await loadPurchases(), limit);
}
