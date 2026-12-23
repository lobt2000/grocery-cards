import { t } from '../../i18n/uk';
import type { StoreId } from '../../sync/saleMatches/types';
import { exclusiveStoreForName } from '../../util/storeBrands';

export function shopUnavailableReason(itemName: string, shop: StoreId): string | null {
  const exclusive = exclusiveStoreForName(itemName);
  return exclusive && exclusive !== shop ? t.proposals.noAnalog : null;
}
