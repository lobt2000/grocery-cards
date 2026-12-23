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

const ALL_EXCLUSIVE_BRANDS = [...SILPO_EXCLUSIVE_BRANDS, ...ATB_EXCLUSIVE_BRANDS] as const;

/** Remove store-only private-label phrases so we can search the other chain by product type. */
export function stripExclusiveBrand(name: string): string {
  let n = normalizeItemName(name);
  if (!n) return name.trim();
  for (const brand of ALL_EXCLUSIVE_BRANDS) {
    const b = normalizeItemName(brand);
    if (!b) continue;
    const escaped = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    n = n.replace(new RegExp(`(?:^|\\s)${escaped}(?=\\s|$)`, 'gi'), ' ');
  }
  return n.replace(/\s+/g, ' ').trim();
}

/**
 * Catalog search string for a store. When the receipt item is the other chain's
 * private label, strip that brand and mark substitute mode.
 */
export function lookupQueryForStore(
  itemName: string,
  store: StoreId,
): { query: string; substitute: boolean } {
  const exclusive = exclusiveStoreForName(itemName);
  if (exclusive != null && exclusive !== store) {
    const stripped = stripExclusiveBrand(itemName);
    return {
      query: stripped || itemName.trim(),
      substitute: true,
    };
  }
  return { query: itemName.trim(), substitute: false };
}

/**
 * Decide whether a catalog/search hit is a plausible match for this shop.
 * Rejects cross-store private labels and weak name collisions (Премія → Преміум).
 * When `allowSubstitute`, same-brand requirement is skipped (cross-brand analogs).
 */
export function catalogHitAcceptable(opts: {
  queryName: string;
  hitName: string;
  hitBrand?: string | null;
  targetStore: StoreId;
  allowSubstitute?: boolean;
}): boolean {
  const exclusive = exclusiveStoreForName(opts.queryName);
  if (!opts.allowSubstitute && exclusive != null && exclusive !== opts.targetStore) {
    return false;
  }

  const hitBlob = `${opts.hitName} ${opts.hitBrand ?? ''}`.trim();
  const foreign =
    opts.targetStore === 'silpo' ? ATB_EXCLUSIVE_BRANDS : SILPO_EXCLUSIVE_BRANDS;
  if (findExclusiveBrand(hitBlob, foreign)) return false;

  if (!opts.allowSubstitute && exclusive === opts.targetStore) {
    const own =
      opts.targetStore === 'silpo' ? SILPO_EXCLUSIVE_BRANDS : ATB_EXCLUSIVE_BRANDS;
    const queryBrand = findExclusiveBrand(opts.queryName, own);
    if (queryBrand && !containsBrandPhrase(hitBlob, queryBrand)) return false;
  }

  const relQuery = opts.allowSubstitute
    ? stripExclusiveBrand(opts.queryName) || opts.queryName
    : opts.queryName;
  const rel = scoreProductRelevance(relQuery, hitBlob || opts.hitName);
  return rel.ok && rel.score >= 40;
}

/**
 * Чи варто шукати товар у каталозі цієї мережі.
 * Завжди так: для private-label іншого магазину шукаємо substitute (див. lookupQueryForStore).
 */
export function shouldLookupStore(
  _itemName: string,
  _store: StoreId,
  _counts?: { silpo: number; atb: number },
): boolean {
  return true;
}
