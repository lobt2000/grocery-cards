export type StoreId = 'silpo' | 'atb';

/** Де діє знижка: лише онлайн, із застосунком магазину, з карткою, у магазині. */
export type PromoWhere = 'online' | 'app' | 'card' | 'store';

/** Акція, у якій бере участь товар: назва групи, де діє, дати. */
export type PromoTag = {
  /** 'silpo:only_online', 'atb:547', 'atb:card', 'atb:online' */
  key: string;
  label: string;
  /** null — невідомо. */
  where: PromoWhere | null;
  /** 'YYYY-MM-DD', перший день. */
  startDate: string | null;
  /** 'YYYY-MM-DD', останній день (включно). */
  endDate: string | null;
  /** «від 2 шт — 33.90 ₴», «3-тя — 0.19 ₴», «з карткою 15.50 ₴» */
  note: string | null;
};

/** Група акцій АТБ (`promo/actions/{id}`). */
export type AtbAction = {
  id: number;
  title: string;
  /** Як віддає АТБ: 'DD.MM.YYYY HH:MM:SS'. */
  endDate: string | null;
  /** HTML. */
  description: string | null;
};

export type SaleMatch = {
  itemName: string;
  productKey: string | null;
  buyCount: number;
  receiptCount: number;
  lastPriceCents: number | null;
  /** 'substitute' — показано замінник іншого бренду (private label іншої мережі). */
  matchBy: 'id' | 'name' | 'catalog' | 'substitute';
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
  silpoSubstitute?: boolean;
  atbSubstitute?: boolean;
  /** До 6 прийнятних варіантів (найкращі спершу, включно з показаним); вибір є, коли їх ≥ 2. */
  silpoAlternatives?: CatalogVariant[];
  atbAlternatives?: CatalogVariant[];
  /** Акції показаного товару: де діють і до коли. */
  silpoPromos?: PromoTag[];
  atbPromos?: PromoTag[];
  /** Id товару в магазині (Сільпо externalProductId, АТБ productCode) — для деталей акцій. */
  silpoProductId?: string | null;
  atbProductId?: string | null;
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
  /** Інший бренд замість private label з чека. */
  substitute?: boolean;
  /** Id товару в магазині (Сільпо externalProductId, АТБ productCode). */
  productId?: string | null;
  promos?: PromoTag[];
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
  silpoSubstitute?: boolean;
  atbSubstitute?: boolean;
  silpoAlternatives?: CatalogVariant[];
  atbAlternatives?: CatalogVariant[];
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
  productId?: string | null;
  promos?: PromoTag[];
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
  last_price_cents?: number | null;
};
