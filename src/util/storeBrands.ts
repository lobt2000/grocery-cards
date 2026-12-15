import { normalizeItemName } from '../db/frequency';
import { scoreProductRelevance } from './productRelevance';

export type StoreId = 'silpo' | 'atb';

/** Silpo private-label phrases (ATB does not sell these). */
export const SILPO_EXCLUSIVE_BRANDS = [
  'премія',
  'premia',
  'повна чаша',
  'повна чашка',
] as const;

/** ATB private-label phrases (Silpo does not sell these). */
export const ATB_EXCLUSIVE_BRANDS = [
  'своя лінія',
  'своя линия',
  'розумний вибір',
  'разумный выбор',
] as const;

/** Whole-phrase match so «премія» does not match «преміум». */
export function containsBrandPhrase(name: string, brand: string): boolean {
  const n = normalizeItemName(name);
  const b = normalizeItemName(brand);
  if (!n || !b) return false;
  const escaped = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, 'i').test(` ${n} `);
}

export function findExclusiveBrand(
  name: string,
  brands: readonly string[],
): string | null {
  const n = normalizeItemName(name);
  for (const b of brands) {
    if (containsBrandPhrase(n, b)) return b;
  }
  return null;
}

/** Which chain uniquely owns this private label, if any. */
export function exclusiveStoreForName(name: string): StoreId | null {
  if (findExclusiveBrand(name, SILPO_EXCLUSIVE_BRANDS)) return 'silpo';
  if (findExclusiveBrand(name, ATB_EXCLUSIVE_BRANDS)) return 'atb';
  return null;
}

/**
 * Decide whether a catalog/search hit is a plausible match for this shop.
 * Rejects cross-store private labels and weak name collisions (Премія → Преміум).
 */
export function catalogHitAcceptable(opts: {
  queryName: string;
  hitName: string;
  hitBrand?: string | null;
  targetStore: StoreId;
}): boolean {
  const exclusive = exclusiveStoreForName(opts.queryName);
  if (exclusive != null && exclusive !== opts.targetStore) return false;

  const hitBlob = `${opts.hitName} ${opts.hitBrand ?? ''}`.trim();
  const foreign =
    opts.targetStore === 'silpo' ? ATB_EXCLUSIVE_BRANDS : SILPO_EXCLUSIVE_BRANDS;
  if (findExclusiveBrand(hitBlob, foreign)) return false;

  if (exclusive === opts.targetStore) {
    const own =
      opts.targetStore === 'silpo' ? SILPO_EXCLUSIVE_BRANDS : ATB_EXCLUSIVE_BRANDS;
    const queryBrand = findExclusiveBrand(opts.queryName, own);
    if (queryBrand && !containsBrandPhrase(hitBlob, queryBrand)) return false;
  }

  const rel = scoreProductRelevance(opts.queryName, hitBlob || opts.hitName);
  return rel.ok && rel.score >= 40;
}

/**
 * Чи варто шукати товар у каталозі цієї мережі.
 * Обмежуємо лише private-label (Премія / Своя лінія…).
 * Національні бренди (Моршинська тощо) шукаємо в ОБОХ мережах,
 * навіть якщо в чеках товар був лише з одного магазину.
 */
export function shouldLookupStore(
  itemName: string,
  store: StoreId,
  _counts?: { silpo: number; atb: number },
): boolean {
  const exclusive = exclusiveStoreForName(itemName);
  if (exclusive != null) return exclusive === store;
  return true;
}
