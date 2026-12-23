/** Pure helpers for the insights screen. No Expo / React Native imports (unit tested in Node). */
import { daysBetween } from '../../db/insightsMath';
import type { BasketItem, InflationItem, MonthlySpend } from '../../db/insightsMath';

export { daysBetween };

/** `count` month keys 'YYYY-MM' ending with the month of `today`, oldest first. */
export function lastMonths(count: number, today: Date): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (count - 1 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

export type MonthBar = { month: string; silpoCents: number; atbCents: number; totalCents: number };

/** One entry per month key, with zeros for months without receipts. */
export function buildMonthBars(rows: MonthlySpend[], months: string[]): MonthBar[] {
  return months.map((month) => {
    const sum = (store: 'silpo' | 'atb') =>
      rows.reduce((acc, r) => (r.month === month && r.store === store ? acc + r.totalCents : acc), 0);
    const silpoCents = sum('silpo');
    const atbCents = sum('atb');
    return { month, silpoCents, atbCents, totalCents: silpoCents + atbCents };
  });
}

/** Bar height in px; any positive value stays visible. */
export function barHeight(value: number, max: number, height: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(2, (Math.min(value, max) / max) * height);
}

/** Evenly spaced points; higher values are higher up. A flat or single series is centered. */
export function sparklinePoints(
  values: number[],
  width: number,
  height: number,
  pad: number,
): { x: number; y: number }[] {
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  return values.map((v, i) => ({
    x: values.length === 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (values.length - 1),
    y: span === 0 ? height / 2 : height - pad - ((v - min) / span) * (height - 2 * pad),
  }));
}

export type BasketComparison = {
  /** Items with a known price in both stores. */
  comparable: number;
  total: number;
  silpoCents: number;
  atbCents: number;
  diffCents: number;
  /** null when nothing is comparable. */
  cheaper: 'silpo' | 'atb' | 'equal' | null;
};

export function compareBasket(items: BasketItem[]): BasketComparison {
  let comparable = 0;
  let silpoCents = 0;
  let atbCents = 0;
  for (const { lastPrice, typicalQty } of items) {
    if (!lastPrice.silpo || !lastPrice.atb) continue;
    comparable += 1;
    silpoCents += Math.round(lastPrice.silpo.unitPriceCents * typicalQty);
    atbCents += Math.round(lastPrice.atb.unitPriceCents * typicalQty);
  }
  const cheaper = !comparable
    ? null
    : silpoCents === atbCents
      ? 'equal'
      : silpoCents < atbCents
        ? 'silpo'
        : 'atb';
  return {
    comparable,
    total: items.length,
    silpoCents,
    atbCents,
    diffCents: Math.abs(silpoCents - atbCents),
    cheaper,
  };
}

/** Largest price changes first; unchanged items are not movers. */
export function topMovers(items: InflationItem[], limit: number): InflationItem[] {
  return items
    .filter((i) => Math.abs(i.change) >= 0.001)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, limit);
}

/** 0.052 → '+5.2%'. */
export function formatPercent(fraction: number): string {
  const pct = Math.round(fraction * 1000) / 10;
  if (pct === 0) return '0%';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
}

/** Ukrainian plural form: 1 день, 2 дні, 5 днів. */
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
