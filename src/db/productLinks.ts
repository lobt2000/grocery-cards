/** Ручні вердикти користувача: «це той самий товар» / «не той». */
import type { ProductLink, ProductLinkVerdict } from '../sync/saleMatches/links';
import { getDb, withWriteLock } from './database';

export type { ProductLink, ProductLinkVerdict };

const CHUNK = 500;
let tableReady = false;

/** Викликати лише всередині `withWriteLock` (він не реентерабельний). */
async function createTable() {
  const db = await getDb();
  if (!tableReady) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS product_links (
        item_norm TEXT NOT NULL,
        store TEXT NOT NULL,
        external_key TEXT NOT NULL,
        verdict TEXT NOT NULL CHECK (verdict IN ('confirmed', 'rejected')),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (item_norm, store, external_key)
      );
    `);
    tableReady = true;
  }
  return db;
}

/** `verdict = null` прибирає вердикт (undo). */
export async function setProductLink(
  itemNorm: string,
  store: ProductLink['store'],
  externalKey: string,
  verdict: ProductLinkVerdict | null,
): Promise<void> {
  await withWriteLock(async () => {
    const db = await createTable();
    if (verdict == null) {
      await db.runAsync(
        'DELETE FROM product_links WHERE item_norm = ? AND store = ? AND external_key = ?',
        itemNorm,
        store,
        externalKey,
      );
      return;
    }
    await db.runAsync(
      `INSERT OR REPLACE INTO product_links (item_norm, store, external_key, verdict, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      itemNorm,
      store,
      externalKey,
      verdict,
      new Date().toISOString(),
    );
  });
}

export async function getProductLinks(itemNorms: string[]): Promise<ProductLink[]> {
  if (!itemNorms.length) return [];
  const db = tableReady ? await getDb() : await withWriteLock(createTable);
  const out: ProductLink[] = [];
  for (let i = 0; i < itemNorms.length; i += CHUNK) {
    const chunk = itemNorms.slice(i, i + CHUNK);
    out.push(
      ...(await db.getAllAsync<ProductLink>(
        `SELECT item_norm AS itemNorm, store, external_key AS externalKey, verdict
         FROM product_links WHERE item_norm IN (${chunk.map(() => '?').join(',')})`,
        ...chunk,
      )),
    );
  }
  return out;
}
