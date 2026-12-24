/**
 * Дати й групи акцій до рядків, що вже на екрані: деталі Сільпо (за externalProductId) та
 * індекс груп АТБ (за кодом товару). Чиста логіка; незмінені рядки лишаються тими самими
 * об'єктами (memo в списку).
 */
import { atbActionTag, atbProductTags, isTagEnded, mergeTags } from './promos';
import type { AtbAction, CatalogVariant, OftenBuyPrice, PromoTag, SaleMatch, StoreId } from './types';

export type PromoSources = {
  silpo: ReadonlyMap<string, PromoTag[]>;
  atb: Readonly<Record<string, PromoTag[]>>;
};

type Row = Record<string, unknown>;

/** Код товару АТБ → теги його груп акцій і власні прапорці (картка, онлайн). */
export function buildAtbPromoIndex(
  groups: readonly { action: AtbAction; products: readonly Row[] }[],
  today: string,
): Record<string, PromoTag[]> {
  const out: Record<string, PromoTag[]> = {};
  for (const { action, products } of groups) {
    const group = atbActionTag(action, today);
    for (const row of products) {
      const code = row.productCode != null ? String(row.productCode).trim() : '';
      if (code) out[code] = mergeTags(out[code], [group], atbProductTags(row));
    }
  }
  // Група «з карткою» і ціна з карткою — це одна умова: лишаємо тег групи з ціною в примітці
  for (const [code, tags] of Object.entries(out)) {
    const card = tags.find((t) => t.key === 'atb:card');
    const group = tags.find((t) => t.where === 'card' && t.key !== 'atb:card');
    if (card && group) {
      out[code] = tags
        .filter((t) => t !== card)
        .map((t) => (t === group ? { ...t, note: t.note ?? card.note } : t));
    }
  }
  return out;
}

/**
 * Без тегів, що вже закінчились: старий кеш (мережа недоступна) не має ховати акцію, яку
 * скан бачить зараз.
 */
export function dropEndedTags(src: PromoSources, today: string): PromoSources {
  const live = (tags: PromoTag[]) => tags.filter((t) => !isTagEnded(t, today));
  return {
    silpo: new Map([...src.silpo].map(([id, tags]) => [id, live(tags)])),
    atb: Object.fromEntries(Object.entries(src.atb).map(([code, tags]) => [code, live(tags)])),
  };
}

const variantOnSale = (v: CatalogVariant) =>
  v.onSale || (v.oldPriceCents != null && v.priceCents != null && v.oldPriceCents > v.priceCents);

/** Id товарів Сільпо, для яких варто взяти деталі: на акції й з відомою акцією. */
export function silpoPromoTargets(
  matches: readonly SaleMatch[],
  prices: Iterable<OftenBuyPrice>,
  limit = 60,
): string[] {
  const out = new Set<string>();
  const add = (id: string | null | undefined, onSale: boolean, promos: PromoTag[] | undefined) => {
    if (out.size < limit && id && onSale && promos?.length) out.add(id);
  };
  for (const m of matches) add(m.silpoProductId, m.silpoOnSale, m.silpoPromos);
  for (const m of matches) {
    for (const v of m.silpoAlternatives ?? []) add(v.productId, variantOnSale(v), v.promos);
  }
  for (const p of prices) {
    for (const v of p.silpoVariants) add(v.productId, variantOnSale(v), v.promos);
  }
  return [...out];
}

const sameTags = (a: readonly PromoTag[], b: readonly PromoTag[] | undefined) =>
  JSON.stringify(a) === JSON.stringify(b ?? []);

/** Нові теги або null, якщо нічого не змінилось. Свіжі дані з джерела мають пріоритет. */
function attached(
  src: PromoSources,
  store: StoreId,
  productId: string | null | undefined,
  promos: PromoTag[] | undefined,
): PromoTag[] | null {
  if (!productId) return null;
  const fresh = store === 'silpo' ? src.silpo.get(productId) : src.atb[productId];
  if (!fresh?.length) return null;
  const merged = mergeTags(fresh, promos);
  return sameTags(merged, promos) ? null : merged;
}

function variantsWith(src: PromoSources, list: CatalogVariant[] | undefined): CatalogVariant[] | null {
  if (!list?.length) return null;
  let changed = false;
  const out = list.map((v) => {
    const next = attached(src, v.store, v.productId, v.promos);
    if (!next) return v;
    changed = true;
    return { ...v, promos: next };
  });
  return changed ? out : null;
}

export function withMatchPromos(matches: SaleMatch[], src: PromoSources): SaleMatch[] {
  let changed = false;
  const out = matches.map((m) => {
    let row = m;
    for (const store of ['silpo', 'atb'] as const) {
      const promos = attached(src, store, m[`${store}ProductId`], m[`${store}Promos`]);
      if (promos) row = { ...row, [`${store}Promos`]: promos };
      const alternatives = variantsWith(src, m[`${store}Alternatives`]);
      if (alternatives) row = { ...row, [`${store}Alternatives`]: alternatives };
    }
    if (row !== m) changed = true;
    return row;
  });
  return changed ? out : matches;
}

export function withPricePromos(
  prices: Map<string, OftenBuyPrice>,
  src: PromoSources,
): Map<string, OftenBuyPrice> {
  let changed = false;
  const out = new Map<string, OftenBuyPrice>();
  for (const [key, p] of prices) {
    let row = p;
    for (const field of [
      'silpoVariants',
      'atbVariants',
      'silpoAlternatives',
      'atbAlternatives',
    ] as const) {
      const next = variantsWith(src, p[field]);
      if (next) row = { ...row, [field]: next };
    }
    if (row !== p) changed = true;
    out.set(key, row);
  }
  return changed ? out : prices;
}
