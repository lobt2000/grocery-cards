import { getDb, type StoreId } from './database';

export type ReceiptRow = {
  id: number;
  store: StoreId;
  external_id: string;
  bought_at: string | null;
  total_cents: number | null;
  item_count: number;
};

export type ReceiptItemRow = {
  id: number;
  name: string;
  qty: number | null;
  unit_price_cents: number | null;
  product_key: string | null;
};

/** All receipts, newest first (small rows; the screen's list is virtualized). */
export async function listReceipts(): Promise<ReceiptRow[]> {
  const db = await getDb();
  return db.getAllAsync<ReceiptRow>(
    `SELECT r.id, r.store, r.external_id, r.bought_at, r.total_cents,
            (SELECT COUNT(*) FROM receipt_items i WHERE i.receipt_id = r.id) AS item_count
     FROM receipts r
     ORDER BY COALESCE(r.bought_at, '') DESC, r.id DESC`,
  );
}

export async function listReceiptItems(receiptId: number): Promise<ReceiptItemRow[]> {
  const db = await getDb();
  return db.getAllAsync<ReceiptItemRow>(
    `SELECT id, name, qty, unit_price_cents, product_key
     FROM receipt_items WHERE receipt_id = ? ORDER BY id`,
    receiptId,
  );
}
