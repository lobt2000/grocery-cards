import { normalizeItemName } from '../../db/frequency';
import type { StoreId } from './types';

export type ProductLinkVerdict = 'confirmed' | 'rejected';

export type ProductLink = {
  itemNorm: string;
  store: StoreId;
  externalKey: string;
  verdict: ProductLinkVerdict;
};

/** Стабільний ключ товару магазину: перший id/штрихкод, інакше нормалізована назва. */
export function externalKeyOf(productKeys: readonly string[], title: string): string {
  return productKeys[0] ?? `name:${normalizeItemName(title)}`;
}

export type LinkIndex = (
  itemNorm: string,
  store: StoreId,
  productKeys: readonly string[],
  title: string,
) => ProductLinkVerdict | null;

export function buildLinkIndex(links: readonly ProductLink[]): LinkIndex {
  const map = new Map(links.map((l) => [`${l.itemNorm}|${l.store}|${l.externalKey}`, l.verdict]));
  return (itemNorm, store, productKeys, title) => {
    if (!map.size) return null;
    for (const key of [...productKeys, `name:${normalizeItemName(title)}`]) {
      const verdict = map.get(`${itemNorm}|${store}|${key}`);
      if (verdict) return verdict;
    }
    return null;
  };
}
