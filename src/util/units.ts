/**
 * Вагові ціни: у Сільпо вітрина часто показує ₴/100 г, в АТБ — ₴/кг.
 * У API Сільпо `ratio` каже, за що саме `price` (кг vs 100г); `displayRatio` — лише підпис на вітрині.
 * Для порівняння завжди зводимо до ₴/кг (×10 якщо ціна за 100 г).
 */

export type PriceUnit = 'per_kg' | 'per_100g' | 'per_piece' | 'unknown';

export type PackInfo = {
  unit: PriceUnit;
  /** Маса упаковки в грамах, якщо відома з назви (напр. 300 г). */
  packGrams: number | null;
  byWeight: boolean;
  labelUk: string;
  /** Вітрина показує ₴/100 г, хоча API-ціна вже за кг (типово Сільпо). */
  shelfShowsPer100g?: boolean;
};

// `\b` is ASCII-only in JS regex — it never matches after Cyrillic «г», so use an explicit
// "no letter follows" guard. `(?:^|[^\d.,])` stops «1100 г» from reading as «100 г».
const NOT_LETTER = '(?![a-zа-яіїєґ])';
const GRAM_RE = new RegExp(`(\\d+[.,]?\\d*)\\s*(?:г|g)${NOT_LETTER}`, 'i');
const KG_RE = new RegExp(`(\\d+[.,]?\\d*)\\s*(?:кг|kg)${NOT_LETTER}`, 'i');
const PER_100_RE = new RegExp(
  `(?:^|[^\\d.,])(?:за\\s*)?100\\s*(?:г|g)${NOT_LETTER}|\\/\\s*100\\s*(?:г|g)|₴\\s*\\/\\s*100`,
  'i',
);

export function parsePackInfo(
  name: string,
  opts?: { byWeightHint?: boolean | null; store?: 'silpo' | 'atb' },
): PackInfo {
  const n = name.trim();
  const byWeight = Boolean(opts?.byWeightHint);

  if (PER_100_RE.test(n)) {
    return { unit: 'per_100g', packGrams: 100, byWeight: true, labelUk: '₴/100 г' };
  }

  const kg = n.match(KG_RE);
  if (kg) {
    const v = Number(kg[1].replace(',', '.'));
    const grams = Number.isFinite(v) ? Math.round(v * 1000) : 1000;
    return {
      unit: grams >= 1000 && byWeight ? 'per_kg' : 'per_piece',
      packGrams: grams,
      byWeight,
      labelUk: byWeight ? '₴/кг' : '₴/уп.',
    };
  }

  const g = n.match(GRAM_RE);
  if (g) {
    const grams = Math.round(Number(g[1].replace(',', '.')));
    // Фіксована упаковка (300 г) — ціна за упаковку, не за 100 г
    if (!byWeight && grams > 0 && grams < 1000) {
      return { unit: 'per_piece', packGrams: grams, byWeight: false, labelUk: '₴/уп.' };
    }
    if (grams === 100) {
      return { unit: 'per_100g', packGrams: 100, byWeight: true, labelUk: '₴/100 г' };
    }
  }

  if (byWeight) {
    // Без явного «100 г» у назві — обидві мережі трактуємо як ₴/кг.
    // (У Сільпо ecom `ratio` часто = кг, навіть якщо вітрина пише 100 г.)
    return {
      unit: 'per_kg',
      packGrams: 1000,
      byWeight: true,
      labelUk: '₴/кг',
      shelfShowsPer100g: opts?.store === 'silpo',
    };
  }

  return { unit: 'unknown', packGrams: null, byWeight: false, labelUk: '₴' };
}

/** Привести ціну до копійок за 1 кг, якщо можливо (₴/100 г → ×10). */
export function toPricePerKgCents(
  priceCents: number | null | undefined,
  pack: PackInfo,
): number | null {
  if (priceCents == null || priceCents <= 0) return null;
  if (pack.unit === 'per_kg') return priceCents;
  if (pack.unit === 'per_100g') return priceCents * 10;
  if (pack.unit === 'per_piece' && pack.packGrams != null && pack.packGrams > 0) {
    return Math.round((priceCents * 1000) / pack.packGrams);
  }
  return null;
}

/** Ціна «як на вітрині» за 100 г: або сира ₴/100 г, або кг/10. */
export function toPricePer100gCents(
  priceCents: number | null | undefined,
  pack: PackInfo,
): number | null {
  if (priceCents == null || priceCents <= 0) return null;
  if (pack.unit === 'per_100g') return priceCents;
  if (pack.unit === 'per_kg' || pack.shelfShowsPer100g) {
    return Math.round(priceCents / 10);
  }
  const perKg = toPricePerKgCents(priceCents, pack);
  return perKg != null ? Math.round(perKg / 10) : null;
}

export function formatMoneyUah(cents: number | null | undefined): string {
  if (cents == null) return '—';
  return `${(cents / 100).toFixed(2)} ₴`;
}
