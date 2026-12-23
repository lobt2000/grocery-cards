/** `content.data` of every sale notification. */
export type SaleNotifyData = { type: 'sale-notify'; tab: 'sales' };

export const SALE_NOTIFY_DATA: SaleNotifyData = { type: 'sale-notify', tab: 'sales' };

export function isSaleNotifyData(data: unknown): data is SaleNotifyData {
  return (
    typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'sale-notify'
  );
}
