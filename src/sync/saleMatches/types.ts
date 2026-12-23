export type StoreId = 'silpo' | 'atb';

export type SaleMatch = {
  itemName: string;
  productKey: string | null;
  buyCount: number;
  receiptCount: number;
  lastPriceCents: number | null;
  matchBy: 'id' | 'name' | 'catalog';
  silpoOffer: string | null;
  atbOffer: string | null;
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOldPriceCents: number | null;
  atbOldPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
  bestShop: 'silpo' | 'atb' | null;
  score: number;
  silpoImageUrl: string | null;
  atbImageUrl: string | null;
  /** Вагове порівняння вже в ₴/кг. */
  silpoUnitLabel: string | null;
  atbUnitLabel: string | null;
  /** `item_norm` для product_links. */
  itemNorm?: string;
  /** `external_key` показаного товару для product_links; null — нема що підтверджувати. */
  silpoExternalKey?: string | null;
  atbExternalKey?: string | null;
  /** Користувач підтвердив цю пару. */
  silpoConfirmed?: boolean;
  atbConfirmed?: boolean;
  /** 0..1; 1 — збіг за ключем або підтверджено. */
  silpoConfidence?: number | null;
  atbConfidence?: number | null;
};

/** Один варіант з каталогу (упаковка / бренд / вагове). */
export type CatalogVariant = {
  store: StoreId;
  name: string;
  brand: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  onSale: boolean;
  imageUrl: string | null;
  unitLabel: string;
  /** Порівняльна ціна: завжди ₴/кг для вагового (після ×10 з 100 г). */
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
  byWeight: boolean;
  pricedPer100g: boolean;
  shelfPer100gCents: number | null;
  externalKey?: string;
  confidence?: number;
  confirmed?: boolean;
};

export type OftenBuyPrice = {
  normName: string;
  silpoVariants: CatalogVariant[];
  atbVariants: CatalogVariant[];
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOldPriceCents: number | null;
  atbOldPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
  bestShop?: StoreId | null;
};

export type Offer = {
  store: StoreId;
  title: string;
  productKeys: string[];
  priceCents: number | null;
  oldPriceCents: number | null;
  onSale: boolean;
  byWeight: boolean;
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
};

export type CatalogHit = CatalogVariant & { productKeys: string[] };

/** Поля ItemStat, потрібні матчеру. */
export type MatchItem = {
  norm_name: string;
  display_name: string;
  product_key: string | null;
  receipt_count: number;
  silpo_count: number;
  atb_count: number;
};
