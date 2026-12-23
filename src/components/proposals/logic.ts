/** Чиста логіка екрана «Пропозиції»: без react-native / expo, покрита тестами. */
import type { CatalogVariant, OftenBuyPrice, SaleMatch, StoreId } from '../../sync/saleMatches/types';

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
  if (m.silpoOnSale && m.silpoPriceCents != null) {
    candidates.push({ shop: 'Сільпо', price: m.silpoPriceCents });
  }
  if (m.atbOnSale && m.atbPriceCents != null) {
    candidates.push({ shop: 'АТБ', price: m.atbPriceCents });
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
  };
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

export type OftenItem = {
  norm_name: string;
  display_name: string;
  receipt_count: number;
  buy_count: number;
  last_price_cents: number | null;
};

/** Картка «Часто купую» розкладена на плаский список, щоб віртуалізувати кожен варіант. */
export type OftenRow =
  | { type: 'head'; key: string; item: OftenItem }
  | { type: 'shop'; key: string; store: StoreId; count: number; itemName: string }
  | { type: 'variant'; key: string; itemNorm: string; variant: CatalogVariant; verdict: Verdict }
  | { type: 'foot'; key: string };

export function buildOftenRows(
  items: readonly OftenItem[],
  prices: ReadonlyMap<string, OftenBuyPrice>,
  overrides: Overrides,
): OftenRow[] {
  const rows: OftenRow[] = [];
  const used = new Set<string>();
  const unique = (base: string) => {
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}#${n}`;
    used.add(key);
    return key;
  };

  for (const item of items) {
    const norm = item.norm_name;
    const price = prices.get(norm);
    rows.push({ type: 'head', key: unique(`head|${norm}`), item });
    for (const store of ['silpo', 'atb'] as const) {
      const shown: { variant: CatalogVariant; verdict: Verdict }[] = [];
      for (const variant of price?.[`${store}Variants`] ?? []) {
        const verdict = effectiveVerdict(
          overrides,
          norm,
          store,
          variant.externalKey,
          variant.confirmed,
        );
        if (verdict !== 'rejected') shown.push({ variant, verdict });
      }
      rows.push({
        type: 'shop',
        key: unique(`shop|${norm}|${store}`),
        store,
        count: shown.length,
        itemName: item.display_name,
      });
      for (const { variant, verdict } of shown) {
        rows.push({
          type: 'variant',
          key: unique(`variant|${norm}|${store}|${variant.externalKey ?? variant.name}`),
          itemNorm: norm,
          variant,
          verdict,
        });
      }
    }
    rows.push({ type: 'foot', key: unique(`foot|${norm}`) });
  }
  return rows;
}
