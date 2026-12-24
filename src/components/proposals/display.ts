/** Тексти карток «Пропозиції»: чисті функції без react-native, покриті тестами. */
import { daysBetween } from '../../db/insightsMath';
import { t } from '../../i18n/uk';
import type { CatalogVariant, PromoTag } from '../../sync/saleMatches/types';
import { pluralUk } from '../../util/plural';
import { formatClock } from '../../util/savedAt';
import { formatMoneyUah } from '../../util/units';

const PURCHASES = ['покупка', 'покупки', 'покупок'] as const;
const DAYS = ['день', 'дні', 'днів'] as const;

/** 'YYYY-MM-DD' → 'DD.MM'. */
const dayMonth = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

/** Простий рядок замість тексту помилки (англійською, технічного). */
export function refreshFailedText(hasData: boolean): string {
  return hasData ? t.proposals.scanFailedKeep : t.proposals.scanFailedEmpty;
}

/** «3 покупки · востаннє 55.90 ₴» */
export function purchasesLine(item: { receipt_count: number; last_price_cents: number | null }): string {
  const count = `${item.receipt_count} ${pluralUk(item.receipt_count, PURCHASES)}`;
  return item.last_price_cents == null ? count : `${count} · востаннє ${formatMoneyUah(item.last_price_cents)}`;
}

/** Ціле число відсотків знижки; null, коли знижки нема. */
export function discountPercent(price: number | null, old: number | null): number | null {
  if (price == null || old == null || old <= 0 || old <= price) return null;
  const pct = Math.round(((old - price) / old) * 100);
  return pct > 0 ? pct : null;
}

/** «24.12–30.12 · ще 6 днів», «до 06.01 · ще 13 днів», «до 24.12 · останній день»; null — без дат або минула. */
export function promoDateText(tag: PromoTag, today: string): string | null {
  const end = tag.endDate;
  if (!end || end < today) return null;
  const range = tag.startDate ? `${dayMonth(tag.startDate)}–${dayMonth(end)}` : `до ${dayMonth(end)}`;
  const left = daysBetween(today, end);
  return `${range} · ${left <= 0 ? 'останній день' : `ще ${left} ${pluralUk(left, DAYS)}`}`;
}

/** Тег, що закінчується найраніше (серед незакінчених з датою). */
export function soonestTag(tags: readonly PromoTag[], today: string): PromoTag | null {
  let best: PromoTag | null = null;
  for (const t of tags) {
    if (!t.endDate || t.endDate < today) continue;
    if (!best || t.endDate < best.endDate!) best = t;
  }
  return best;
}

/** «Оновлено 10:22» / «Оновлено вчора 22:10» / «Оновлено 21.12 09:05» (місцевий час). */
export function updatedText(builtAt: string | null, now: Date): string | null {
  const clock = builtAt ? formatClock(Date.parse(builtAt), now, false) : null;
  return clock && `Оновлено ${clock}`;
}

/** Рядок стану «Акцій». Перший пошук без збереженого списку — «Шукаю акції…», а не «0 акцій». */
export function salesStatusText(builtAt: string | null, count: number, busy: boolean, now: Date): string {
  if (busy && !builtAt && count === 0) return t.proposals.firstScan;
  return [updatedText(builtAt, now), t.proposals.salesCount(count)].filter(Boolean).join(' · ');
}

/** Порожні «Акції»: усе сховав фільтр; ще шукаємо; або справді нема. */
export function salesEmptyText(busy: boolean, anySales: boolean): string {
  if (anySales) return t.proposals.nothingFiltered;
  return busy ? t.proposals.scanningSales : t.proposals.emptySales;
}

/** Рядок під назвою варіанта: «Моршинська · вагове · ₴/кг · акція». Голе «₴» нічого не каже — без нього. */
export function variantMeta(
  v: Pick<CatalogVariant, 'brand' | 'byWeight' | 'pricedPer100g' | 'substitute'>,
  unitLabel: string | null,
  onSale: boolean,
): string {
  return [
    v.brand,
    v.byWeight && 'вагове',
    unitLabel !== '₴' && unitLabel,
    v.pricedPer100g && 'з ₴/100 г ×10',
    onSale && 'акція',
    v.substitute && t.proposals.otherBrand,
  ]
    .filter(Boolean)
    .join(' · ');
}
