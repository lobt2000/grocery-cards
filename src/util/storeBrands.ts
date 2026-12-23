import { normalizeItemName } from '../db/frequency';
import { scoreProductRelevance } from './productRelevance';

export type StoreId = 'silpo' | 'atb';

/** Silpo private-label phrases (ATB does not sell these). */
export const SILPO_EXCLUSIVE_BRANDS = [
  'премія',
  'premia',
  'повна чаша',
  'повна чашка',
  'сільпо',
  'власна кондитерська',
] as const;

/**
 * ATB private-label phrases (Silpo does not sell these). Taken from ATB's own
 * `label: "Власна марка АТБ"`; Глобино carries that label too but is sold in Silpo, so it is not here.
 */
export const ATB_EXCLUSIVE_BRANDS = [
  'своя лінія',
  'своя линия',
  'розумний вибір',
  'разумный выбор',
  'щоденний збір',
  'день у день',
  'шеф кухар',
  'de luxe foods',
] as const;

/** Whole-phrase match so «премія» does not match «преміум». */
export function containsBrandPhrase(name: string, brand: string): boolean {
  const n = normalizeItemName(name);
  const b = normalizeItemName(brand);
  if (!n || !b) return false;
  return ` ${n} `.includes(` ${b} `);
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
 * Remove store-only private-label phrases so the other chain can be searched by product type.
 * Works on the raw name: «2,5%» and pack size must survive for the hard gates.
 */
export function stripExclusiveBrand(name: string): string {
  let out = name;
  for (const brand of [...SILPO_EXCLUSIVE_BRANDS, ...ATB_EXCLUSIVE_BRANDS]) {
    const phrase = brand.split(' ').join('[\\s-]+');
    out = out.replace(
      new RegExp(`(^|[^a-zа-яіїєґё])[«"“]?${phrase}[»"”]?(?![a-zа-яіїєґё])`, 'gi'),
      '$1 ',
    );
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Catalog search string for a store. When the item is the other chain's private label,
 * the brand is stripped and the result is a cross-brand substitute.
 */
export function lookupQueryForStore(
  itemName: string,
  store: StoreId,
): { query: string; substitute: boolean } {
  const exclusive = exclusiveStoreForName(itemName);
  if (exclusive != null && exclusive !== store) {
    return { query: stripExclusiveBrand(itemName) || itemName.trim(), substitute: true };
  }
  return { query: itemName.trim(), substitute: false };
}

/**
 * Decide whether a catalog/search hit is a plausible match for this shop.
 * Rejects cross-store private labels and weak name collisions (Премія → Преміум).
 * `allowSubstitute`: the query's own private label is ignored (cross-brand analogs); type,
 * fat and size gates still apply.
 */
export function catalogHitAcceptable(opts: {
  queryName: string;
  hitName: string;
  hitBrand?: string | null;
  targetStore: StoreId;
  allowSubstitute?: boolean;
  /** Same product of another brand (the query's brand is not sold in this chain). */
  ignoreBrand?: boolean;
}): boolean {
  const queryName = opts.allowSubstitute
    ? stripExclusiveBrand(opts.queryName) || opts.queryName
    : opts.queryName;
  const exclusive = exclusiveStoreForName(queryName);
  if (exclusive != null && exclusive !== opts.targetStore) return false;

  const hitBlob = `${opts.hitName} ${opts.hitBrand ?? ''}`.trim();
  const foreign =
    opts.targetStore === 'silpo' ? ATB_EXCLUSIVE_BRANDS : SILPO_EXCLUSIVE_BRANDS;
  if (findExclusiveBrand(hitBlob, foreign)) return false;

  if (exclusive === opts.targetStore) {
    const own =
      opts.targetStore === 'silpo' ? SILPO_EXCLUSIVE_BRANDS : ATB_EXCLUSIVE_BRANDS;
    const queryBrand = findExclusiveBrand(queryName, own);
    if (queryBrand && !containsBrandPhrase(hitBlob, queryBrand)) return false;
  }

  const rel = scoreProductRelevance(queryName, opts.hitName, {
    hitBrand: opts.hitBrand,
    ignoreBrand: opts.ignoreBrand,
  });
  return rel.ok && rel.score >= 40;
}

/**
 * Чи варто шукати товар у каталозі цієї мережі.
 * Завжди так: для private label іншої мережі шукаємо замінник (див. lookupQueryForStore).
 */
export function shouldLookupStore(_itemName: string, _store: StoreId): boolean {
  return true;
}
