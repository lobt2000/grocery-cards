/** Остання повна збірка акцій: показуємо її одразу після запуску застосунку. */
import { getDb, withWriteLock } from '../../db/database';
import { readKv, writeKv } from '../../db/kvCache';
import type { SaleMatch } from './types';

const KEY = 'sale_matches';

/** Старша за це збірка оновлюється сама при відкритті «Пропозицій». */
export const AUTO_REFRESH_MS = 6 * 60 * 60_000;

/** Масив рядків із назвою; інша форма (стара збірка, сміття) — немає збереженого списку. */
export function parseSavedMatches(value: unknown): SaleMatch[] | null {
  if (!Array.isArray(value)) return null;
  const ok = value.every(
    (m) => m != null && typeof m === 'object' && typeof (m as { itemName?: unknown }).itemName === 'string',
  );
  return ok ? (value as SaleMatch[]) : null;
}

/** Немає збірки, вона стара або з майбутнього (переведений годинник) — оновити. */
export function shouldAutoRefresh(builtAt: string | null, now: Date): boolean {
  if (!builtAt) return true;
  const age = now.getTime() - Date.parse(builtAt);
  return !(age >= 0 && age < AUTO_REFRESH_MS);
}

export async function loadSavedSaleMatches(): Promise<{ matches: SaleMatch[]; builtAt: string } | null> {
  try {
    const entry = await readKv(await getDb(), KEY);
    const matches = entry ? parseSavedMatches(entry.value) : null;
    return entry && matches ? { matches, builtAt: entry.updatedAt } : null;
  } catch {
    return null;
  }
}

export async function saveSaleMatches(matches: SaleMatch[], now: Date): Promise<void> {
  try {
    await withWriteLock(async () => writeKv(await getDb(), KEY, matches, now));
  } catch {
    // it's a cache: the next scan saves again
  }
}
