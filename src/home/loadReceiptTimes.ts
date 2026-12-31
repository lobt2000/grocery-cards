import { getDb } from '../db/database';
import { parseBoughtAt } from '../db/insightsMath';
import type { ReceiptTime } from './likelyStore';

/** Receipt times of the last ~90 days as local epoch ms (for the card order). */
export async function loadRecentReceiptTimes(): Promise<ReceiptTime[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ store: 'silpo' | 'atb'; bought_at: string }>(
    `SELECT store, bought_at FROM receipts WHERE bought_at IS NOT NULL ORDER BY bought_at DESC, id DESC LIMIT 400`,
  );
  const out: ReceiptTime[] = [];
  for (const r of rows) {
    const p = parseBoughtAt(r.bought_at);
    if (!p) continue;
    // parseBoughtAt returns wall-clock time in UTC fields; rebuild it as a local time.
    const w = new Date(p.time);
    out.push({
      store: r.store,
      time: new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes()).getTime(),
    });
  }
  return out;
}
