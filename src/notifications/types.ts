export type SaleSnapshotRow = {
  itemKey: string;
  name: string;
  /** null = not on sale in this shop; 0 = on sale, price unknown. */
  silpoSaleCents: number | null;
  atbSaleCents: number | null;
};

export type SaleChange = SaleSnapshotRow & {
  kind: 'new' | 'price' | 'shop';
};

export type SaleNotifyMeta = {
  immediateCountDate: string | null;
  immediateCount: number;
  lastDigestDate: string | null;
  lastRunAt: string | null;
};

export type NotifySettings = {
  immediate: boolean;
  digest: boolean;
  /** «Підсумок місяця» on the 1st. Default on. */
  monthly: boolean;
  prompted: boolean;
};
