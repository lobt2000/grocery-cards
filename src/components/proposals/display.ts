/** Тексти карток «Пропозиції»: чисті функції без react-native, покриті тестами. */
import { addDays, dayKey } from '../../db/insightsMath';
import { t } from '../../i18n/uk';
import type { PromoTag } from '../../sync/saleMatches/types';
import { pluralUk } from '../../util/plural';
import { formatMoneyUah } from '../../util/units';

const PURCHASES = ['покупка', 'покупки', 'покупок'] as const;
const DAYS = ['день', 'дні', 'днів'] as const;
const DAY_MS = 24 * 60 * 60_000;

const pad = (n: number) => String(n).padStart(2, '0');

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
  const left = Math.round((Date.parse(end) - Date.parse(today)) / DAY_MS);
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
  if (!builtAt) return null;
  const at = new Date(builtAt);
  if (Number.isNaN(at.getTime())) return null;
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const day = dayKey(at);
  const today = dayKey(now);
  if (day === today) return `Оновлено ${time}`;
  if (day === addDays(today, -1)) return `Оновлено вчора ${time}`;
  return `Оновлено ${dayMonth(day)} ${time}`;
}
