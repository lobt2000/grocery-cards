/** Чиста логіка екрана «Пропозиції»: без react-native / expo, покрита тестами. */
import type {
  CatalogVariant,
  OftenBuyPrice,
  PromoTag,
  SaleMatch,
  StoreId,
} from '../../sync/saleMatches/types';
import type { ProductLink } from '../../sync/saleMatches/links';
import { allDatedTagsEnded, isOnlineOnly } from '../../sync/saleMatches/promos';
import { t } from '../../i18n/uk';
import { compareOftenBuy } from '../../util/oftenBuyScore';

export type Verdict = 'confirmed' | 'rejected' | null;

/** Вердикти, поставлені в цій сесії (null — скасовано). Мають пріоритет над даними. */
export type Overrides = ReadonlyMap<string, Verdict>;

export type VerdictRequest = {
  itemNorm: string;
  store: StoreId;
  externalKey: string;
  next: Verdict;
  prev: Verdict;
};

export const LOW_CONFIDENCE = 0.6;

/** Лічильник поколінь: результат застарілого асинхронного запиту треба відкинути. */
export function createGeneration() {
  let current = 0;
  return {
    next: () => ++current,
    isCurrent: (id: number) => id === current,
  };
}

export function verdictKey(itemNorm: string, store: StoreId, externalKey: string): string {
  return `${itemNorm}|${store}|${externalKey}`;
}

export function effectiveVerdict(
  overrides: Overrides,
  itemNorm: string | null | undefined,
  store: StoreId,
  externalKey: string | null | undefined,
  confirmed: boolean | undefined,
): Verdict {
  if (itemNorm && externalKey) {
    const key = verdictKey(itemNorm, store, externalKey);
    if (overrides.has(key)) return overrides.get(key) ?? null;
  }
  return confirmed ? 'confirmed' : null;
}

export function isMaybeMatch(confidence: number | null | undefined, verdict: Verdict): boolean {
  return verdict !== 'confirmed' && confidence != null && confidence < LOW_CONFIDENCE;
}

export function saveLine(m: SaleMatch): string | null {
  const last = m.lastPriceCents;
  if (last == null) return null;
  const candidates: { shop: string; price: number }[] = [];
  for (const store of ['silpo', 'atb'] as const) {
    const price = m[`${store}PriceCents`];
    if (!m[`${store}OnSale`] || price == null) continue;
    const online = isOnlineOnly(m[`${store}Promos`]) ? ' (лише онлайн)' : '';
    candidates.push({ shop: `${t.stores[store]}${online}`, price });
  }
  const best = candidates.filter((c) => c.price < last).sort((a, b) => a.price - b.price)[0];
  if (!best) return null;
  const save = ((last - best.price) / 100).toFixed(0);
  return `Економія ~${save} ₴ у ${best.shop} порівняно з останньою покупкою`;
}

function withoutSide(m: SaleMatch, store: StoreId): SaleMatch {
  return {
    ...m,
    [`${store}Offer`]: null,
    [`${store}PriceCents`]: null,
    [`${store}OldPriceCents`]: null,
    [`${store}OnSale`]: false,
    [`${store}ImageUrl`]: null,
    [`${store}UnitLabel`]: null,
    [`${store}ExternalKey`]: null,
    [`${store}Confidence`]: null,
    [`${store}Promos`]: [],
    [`${store}ProductId`]: null,
  };
}

/**
 * Збережений список будувався до пізніших ✓/✗: застосувати їх так, як це зробив би новий
 * скан. ✓ — лише з наявного зв'язку (знятий ✓ не повертається), ✗ ховає сторону й варіант,
 * картка без жодної акції зникає. Незмінені рядки — той самий об'єкт.
 */
export function applyLinks(matches: readonly SaleMatch[], links: readonly ProductLink[]): SaleMatch[] {
  const verdicts = new Map(links.map((l) => [verdictKey(l.itemNorm, l.store, l.externalKey), l.verdict]));
  const verdictOf = (norm: string, store: StoreId, key: string | null | undefined) =>
    key ? verdicts.get(verdictKey(norm, store, key)) : undefined;
  const out: SaleMatch[] = [];
  for (const match of matches) {
    const norm = match.itemNorm;
    if (!norm) {
      out.push(match);
      continue;
    }
    let row = match;
    for (const store of ['silpo', 'atb'] as const) {
      const verdict = verdictOf(norm, store, row[`${store}ExternalKey`]);
      if (verdict === 'rejected') row = withoutSide(row, store);
      const confirmed = verdict === 'confirmed';
      if (Boolean(row[`${store}Confirmed`]) !== confirmed) row = { ...row, [`${store}Confirmed`]: confirmed };
      const alts = row[`${store}Alternatives`];
      const kept = alts?.filter((v) => verdictOf(norm, store, v.externalKey) !== 'rejected');
      if (alts && kept && kept.length !== alts.length) row = { ...row, [`${store}Alternatives`]: kept };
    }
    if (row === match || row.silpoOnSale || row.atbOnSale) out.push(row);
  }
  return out;
}

/**
 * Мережа недоступна: її акції невідомі, а не закінчились, тож лишаємо попередні сторони цієї
 * мережі. Без збоїв — той самий новий список.
 */
export function keepFailedStoreSales(
  prev: readonly SaleMatch[],
  next: SaleMatch[],
  failedStores: readonly StoreId[],
): SaleMatch[] {
  if (!failedStores.length) return next;
  const out = new Map(next.map((m) => [m.itemNorm ?? m.itemName, m]));
  for (const old of prev) {
    const key = old.itemNorm ?? old.itemName;
    for (const store of failedStores) {
      if (!old[`${store}OnSale`]) continue;
      const row = out.get(key);
      if (row?.[`${store}OnSale`]) continue;
      const side = Object.fromEntries(Object.entries(old).filter(([k]) => k.startsWith(store)));
      out.set(key, row ? { ...row, ...side, bestShop: old.bestShop } : old);
    }
  }
  return [...out.values()];
}

/**
 * Ховає відхилені сторони; картка без жодної акції зникає.
 * Незмінені рядки повертаються тим самим об'єктом (для memo).
 */
export function visibleSales(matches: readonly SaleMatch[], overrides: Overrides): SaleMatch[] {
  const out: SaleMatch[] = [];
  for (const match of matches) {
    let row = match;
    for (const store of ['silpo', 'atb'] as const) {
      const verdict = effectiveVerdict(
        overrides,
        match.itemNorm,
        store,
        match[`${store}ExternalKey`],
        false,
      );
      if (verdict === 'rejected') row = withoutSide(row, store);
    }
    if (row === match || row.silpoOnSale || row.atbOnSale) out.push(row);
  }
  return out;
}

/**
 * Акція, чиї датовані теги всі минули, більше не акція: сторона показує звичайну ціну
 * (стару, якщо відома), «найдешевше» з неї знімається. Картка без жодної акції зникає.
 * Незмінені рядки — той самий об'єкт.
 */
export function dropExpired(matches: readonly SaleMatch[], today: string): SaleMatch[] {
  const out: SaleMatch[] = [];
  for (const match of matches) {
    let row = match;
    for (const store of ['silpo', 'atb'] as const) {
      if (!row[`${store}OnSale`] || !allDatedTagsEnded(row[`${store}Promos`], today)) continue;
      row = {
        ...row,
        [`${store}OnSale`]: false,
        [`${store}PriceCents`]: row[`${store}OldPriceCents`],
        [`${store}OldPriceCents`]: null,
        bestShop: row.bestShop === store ? null : row.bestShop,
      };
    }
    if (row === match || row.silpoOnSale || row.atbOnSale) out.push(row);
  }
  return out;
}

export type SalesFilter = { store: 'all' | StoreId; inStore: boolean };

/** Магазин: у ньому є акція. «У магазині»: є акція без позначки «лише онлайн». */
export function filterSales(matches: readonly SaleMatch[], filter: SalesFilter): SaleMatch[] {
  const stores: StoreId[] = filter.store === 'all' ? ['silpo', 'atb'] : [filter.store];
  return matches.filter((m) =>
    stores.some(
      (store) => m[`${store}OnSale`] && (!filter.inStore || !isOnlineOnly(m[`${store}Promos`])),
    ),
  );
}

/** Варіант, обраний користувачем у шторці (лише на цю сесію). */
export type Picks = ReadonlyMap<string, CatalogVariant>;

export function pickKey(itemNorm: string, store: StoreId): string {
  return `${itemNorm}|${store}`;
}

export function variantKey(v: CatalogVariant): string {
  return v.externalKey ?? v.name;
}

/** Ціна для порівняння: вагове — ₴/кг. */
export function variantPrices(v: CatalogVariant) {
  const perKg = v.byWeight && v.pricePerKgCents != null;
  const price = perKg ? v.pricePerKgCents : v.priceCents;
  const old = perKg ? v.oldPricePerKgCents : v.oldPriceCents;
  return {
    price,
    old,
    onSale: v.onSale || (price != null && old != null && old > price),
    unitLabel: perKg ? '₴/кг' : v.unitLabel || null,
  };
}

/** Варіанти, які можна запропонувати у шторці: без відхилених. */
export function selectableVariants(
  variants: readonly CatalogVariant[] | undefined,
  itemNorm: string,
  store: StoreId,
  overrides: Overrides,
): CatalogVariant[] {
  return (variants ?? []).filter(
    (v) =>
      effectiveVerdict(overrides, itemNorm, store, v.externalKey, v.confirmed) !== 'rejected',
  );
}

function pickedVariant(
  picks: Picks,
  overrides: Overrides,
  itemNorm: string,
  store: StoreId,
): CatalogVariant | null {
  const v = picks.get(pickKey(itemNorm, store));
  if (!v) return null;
  return selectableVariants([v], itemNorm, store, overrides)[0] ?? null;
}

function withVariant(m: SaleMatch, store: StoreId, v: CatalogVariant): SaleMatch {
  const { price, old, onSale, unitLabel } = variantPrices(v);
  return {
    ...m,
    [`${store}Offer`]: v.name,
    [`${store}PriceCents`]: price,
    [`${store}OldPriceCents`]: old,
    [`${store}OnSale`]: onSale,
    [`${store}ImageUrl`]: v.imageUrl,
    [`${store}UnitLabel`]: unitLabel,
    [`${store}ExternalKey`]: v.externalKey ?? null,
    [`${store}Confidence`]: v.confidence ?? null,
    [`${store}Confirmed`]: Boolean(v.confirmed),
    [`${store}Substitute`]: Boolean(v.substitute),
    [`${store}Promos`]: v.promos ?? [],
    [`${store}ProductId`]: v.productId ?? null,
  };
}

/**
 * Накладає вибір зі шторки й прибирає відхилені варіанти з альтернатив. Викликати після
 * `visibleSales`, щоб вибір неакційного варіанта не прибрав картку. Без змін повертає той
 * самий об'єкт (для memo).
 */
export function applyPicks(match: SaleMatch, picks: Picks, overrides: Overrides): SaleMatch {
  const norm = match.itemNorm;
  if (!norm) return match;
  let row = match;
  for (const store of ['silpo', 'atb'] as const) {
    const v = pickedVariant(picks, overrides, norm, store);
    if (v) row = withVariant(row, store, v);
    const alternatives = match[`${store}Alternatives`];
    if (!alternatives) continue;
    const usable = selectableVariants(alternatives, norm, store, overrides);
    if (usable.length !== alternatives.length) {
      row = { ...row, [`${store}Alternatives`]: usable };
    }
  }
  return row;
}

/** Один магазин на картці «Часто купую». */
export type Slot = {
  priceCents: number | null;
  oldPriceCents: number | null;
  onSale: boolean;
  imageUrl: string | null;
  unitLabel: string | null;
  offerName: string | null;
  externalKey: string | null;
  confidence: number | null;
  substitute: boolean;
  verdict: Verdict;
  /** Акції показаного товару. */
  promos: PromoTag[];
  productId: string | null;
  /** Для шторки; вибір пропонуємо за `canChoose`. */
  alternatives: CatalogVariant[];
};

/** Слот сторони рядка акції (той самий вигляд, що й у «Часто»; шторка бере варіанти з рядка). */
export function saleSlot(m: SaleMatch, store: StoreId, verdict: Verdict): Omit<Slot, 'alternatives'> {
  return {
    priceCents: m[`${store}PriceCents`],
    oldPriceCents: m[`${store}OldPriceCents`],
    onSale: m[`${store}OnSale`],
    imageUrl: m[`${store}ImageUrl`],
    unitLabel: m[`${store}UnitLabel`],
    offerName: m[`${store}Offer`],
    externalKey: m[`${store}ExternalKey`] ?? null,
    confidence: m[`${store}Confidence`] ?? null,
    substitute: Boolean(m[`${store}Substitute`]),
    verdict,
    promos: m[`${store}Promos`] ?? [],
    productId: m[`${store}ProductId`] ?? null,
  };
}

/** Є з чого обирати: кілька варіантів, або слот порожній, а прийнятний варіант лишився. */
export function canChoose(alternatives: readonly unknown[], hasPrice: boolean): boolean {
  return alternatives.length >= (hasPrice ? 2 : 1);
}

export function oftenSlot(
  itemNorm: string,
  price: OftenBuyPrice | undefined,
  store: StoreId,
  picks: Picks,
  overrides: Overrides,
): Slot {
  const all = price?.[`${store}Variants`] ?? [];
  const usable = selectableVariants(all, itemNorm, store, overrides);
  const alternatives = selectableVariants(
    price?.[`${store}Alternatives`] ?? all,
    itemNorm,
    store,
    overrides,
  );
  const listed = price?.[`${store}PriceCents`] ?? null;
  const picked = pickedVariant(picks, overrides, itemNorm, store);
  // Без вибору: підтверджений → той, чию ціну порахував матчер → перший за рейтингом.
  const shown =
    picked ??
    usable.find((v) => effectiveVerdict(overrides, itemNorm, store, v.externalKey, v.confirmed)) ??
    usable.find((v) => variantPrices(v).price === listed) ??
    usable[0];

  if (!shown) {
    // Ціна без варіантів (з акції); якщо все відхилено — нічого не показуємо.
    const bare = all.length ? null : listed;
    return {
      priceCents: bare,
      oldPriceCents: bare == null ? null : (price?.[`${store}OldPriceCents`] ?? null),
      onSale: bare != null && Boolean(price?.[`${store}OnSale`]),
      imageUrl: null,
      unitLabel: null,
      offerName: null,
      externalKey: null,
      confidence: null,
      substitute: false,
      verdict: null,
      promos: [],
      productId: null,
      alternatives,
    };
  }
  const p = variantPrices(shown);
  return {
    priceCents: p.price,
    oldPriceCents: p.old,
    onSale: p.onSale,
    imageUrl: shown.imageUrl,
    unitLabel: p.unitLabel,
    offerName: shown.name,
    externalKey: shown.externalKey ?? null,
    confidence: shown.confidence ?? null,
    substitute: Boolean(shown.substitute),
    verdict: effectiveVerdict(overrides, itemNorm, store, shown.externalKey, shown.confirmed),
    promos: shown.promos ?? [],
    productId: shown.productId ?? null,
    alternatives,
  };
}

/** Поля ItemStat, потрібні вкладкам «Часто купую» та «Мої товари». */
export type OftenItem = {
  norm_name: string;
  display_name: string;
  receipt_count: number;
  buy_count: number;
  last_bought_at: string | null;
  last_price_cents: number | null;
  starred_at: string | null;
  bookmarked_at: string | null;
  hidden_from_often_at: string | null;
};

export type FlagAction = 'star' | 'bookmark' | 'remove';

/**
 * Оптимістичне відображення toggleItemStar / toggleItemBookmark / removeFromOftenBuy
 * до перечитування БД.
 */
export function applyFlagAction<T extends OftenItem>(
  often: readonly T[],
  all: readonly T[],
  normName: string,
  action: FlagAction,
  now = new Date(),
): { often: T[]; all: T[] } {
  const current =
    all.find((i) => i.norm_name === normName) ?? often.find((i) => i.norm_name === normName);
  if (!current) return { often: [...often], all: [...all] };
  const stamp = now.toISOString();
  const next: T = { ...current };
  if (action === 'star') {
    if (current.starred_at) {
      next.starred_at = null;
      next.bookmarked_at = null;
    } else {
      next.starred_at = stamp;
      next.hidden_from_often_at = null;
    }
  } else if (action === 'bookmark') {
    next.bookmarked_at = current.bookmarked_at ? null : stamp;
  } else {
    next.starred_at = null;
    next.bookmarked_at = null;
    next.hidden_from_often_at = stamp;
  }

  const swap = (rows: readonly T[]) => rows.map((i) => (i.norm_name === normName ? next : i));
  let list = swap(often);
  if (action === 'remove') list = list.filter((i) => i.norm_name !== normName);
  if (next.starred_at && !list.some((i) => i.norm_name === normName)) list.push(next);
  list.sort((a, b) => compareOftenBuy(a, b, now.getTime()));
  return { often: list, all: swap(all) };
}

/** Пошук у «Мої товари»: усі слова запиту є в нормалізованій назві. */
export function filterItems<T extends { norm_name: string }>(
  items: readonly T[],
  query: string,
): readonly T[] {
  const words = query
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’ʼ‘`´]/g, '')
    .split(/[^a-zа-яіїєґ0-9]+/i)
    .filter(Boolean);
  if (!words.length) return items;
  return items.filter((i) => words.every((w) => i.norm_name.includes(w)));
}
