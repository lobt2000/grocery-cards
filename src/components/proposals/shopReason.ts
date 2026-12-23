import type { StoreId } from '../../sync/saleMatches/types';
import { exclusiveStoreForName } from '../../util/storeBrands';

export function shopUnavailableReason(itemName: string, shop: StoreId): string | null {
  const exclusive = exclusiveStoreForName(itemName);
  if (exclusive === 'silpo' && shop === 'atb') return 'Лише бренд Сільпо';
  if (exclusive === 'atb' && shop === 'silpo') return 'Лише бренд АТБ';
  return null;
}
