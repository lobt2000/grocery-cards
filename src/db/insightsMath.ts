/** Pure calculations behind `insights.ts`. No Expo / React Native imports (unit tested in Node). */
import type { StoreId } from './database';

/** One receipt line with a parseable date. `name` is already normalized. */
export type PurchaseRow = {
  name: string;
  displayName: string;
  receiptId: number;
  store: StoreId;
  /** 'YYYY-MM-DD' */
  day: string;
  /** Sortable wall-clock time, see `parseBoughtAt`. */
  time: number;
  boughtAt: string;
  qty: number;
  unitPriceCents: number | null;
};

export type ReceiptSpendRow = {
  store: StoreId;
  boughtAt: string | null;
  totalCents: number | null;
};

export type GapMethod = 'median' | 'ewma';

export type PredictionOptions = {
  /** Default 'median'. */
  method?: GapMethod;
  /** EWMA weight of the newest gap, 0..1. Default 0.3. */
  alpha?: number;
  /** Minimum distinct purchase days. Default 3. */
  minDays?: number;
  /** Drop items more overdue than this (likely no longer bought). Default: keep all. */
  maxRatio?: number;
  limit?: number;
  /** Defaults to now. */
  today?: Date;
};

export type PurchasePrediction = {
  name: string;
  displayName: string;
  purchaseDays: number;
  gapDays: number;
  /** 'YYYY-MM-DD' */
  lastBoughtDay: string;
  /** 'YYYY-MM-DD' */
  dueDay: string;
  /** days since last purchase / gapDays */
  ratio: number;
  /** 0..1 */
  confidence: number;
  runningLow: boolean;
};

export type PricePoint = {
  boughtAt: string;
  store: StoreId;
  unitPriceCents: number;
};

export type InflationItem = {
  name: string;
  displayName: string;
  store: StoreId;
  firstPriceCents: number;
  lastPriceCents: number;
  /** Fraction: 0.05 = +5% */
  change: number;
  spendCents: number;
};

export type PersonalInflation = {
  months: number;
  /** Spend-weighted median change as a fraction; null without comparable items. */
  change: number | null;
  itemCount: number;
  items: InflationItem[];
};

export type MonthlySpend = {
  /** 'YYYY-MM' */
  month: string;
  store: StoreId;
  totalCents: number;
  receipts: number;
};

export type LastPrice = { unitPriceCents: number; day: string };

export type BasketItem = {
  name: string;
  displayName: string;
  /** Distinct receipts in the window. */
  purchases: number;
  /** Median quantity per receipt. */
  typicalQty: number;
  lastPrice: Record<StoreId, LastPrice | null>;
};

export const RUNNING_LOW_RATIO = 0.8;

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Local calendar day of `date`. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Wall-clock time of a local Date, expressed as if it were UTC. */
function wallClock(d: Date): number {
  return Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  );
}

/**
 * Accepts the `bought_at` shapes stores produce: ISO (with or without zone),
 * 'dd.MM.yyyy[ HH:mm[:ss]]' and epoch seconds / milliseconds.
 */
export function parseBoughtAt(raw: string | null | undefined): { day: string; time: number } | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const done = (time: number) => ({ day: utcDay(time), time });

  if (/^(\d{10}|\d{13})$/.test(s)) {
    return done(wallClock(new Date(s.length === 10 ? Number(s) * 1000 : Number(s))));
  }

  let parts: (string | undefined)[];
  let zone: string | undefined;
  const iso = s.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i,
  );
  if (iso) {
    parts = iso.slice(1, 7);
    zone = iso[7];
  } else {
    const ua = s.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:[ ,T]+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!ua) return null;
    parts = [ua[3], ua[2], ua[1], ua[4], ua[5], ua[6]];
  }

  const [y, mo, d, h, mi, sec] = parts.map((p) => Number(p ?? 0));
  const time = Date.UTC(y, mo - 1, d, h, mi, sec);
  // Rejects rollovers such as month 13 or 31 February.
  if (utcDay(time) !== `${y}-${pad(mo)}-${pad(d)}`) return null;
  if (!zone) return done(time);

  let offsetMin = 0;
  if (zone.toUpperCase() !== 'Z') {
    const z = zone.replace(':', '');
    offsetMin = (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5) || 0));
  }
  return done(wallClock(new Date(time - offsetMin * 60_000)));
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Exponentially weighted moving average, `values` ordered oldest first. */
export function ewma(values: number[], alpha = 0.3): number | null {
  if (!values.length) return null;
  return values.reduce((acc, v, i) => (i === 0 ? v : alpha * v + (1 - alpha) * acc), 0);
}

/** Value at which half of the total weight is reached. */
export function weightedMedian(entries: { value: number; weight: number }[]): number | null {
  const s = entries.filter((e) => e.weight > 0).sort((a, b) => a.value - b.value);
  const half = s.reduce((sum, e) => sum + e.weight, 0) / 2;
  let acc = 0;
  for (let i = 0; i < s.length; i += 1) {
    acc += s[i].weight;
    if (acc === half && i + 1 < s.length) return (s[i].value + s[i + 1].value) / 2;
    if (acc >= half) return s[i].value;
  }
  return null;
}

export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(toDay) - Date.parse(fromDay)) / DAY_MS);
}

export function addDays(day: string, days: number): string {
  return utcDay(Date.parse(day) + days * DAY_MS);
}

/** 0..1: regular gaps (low MAD / median) and more samples score higher. */
export function gapConfidence(gaps: number[]): number {
  const mid = median(gaps);
  if (mid == null || mid <= 0) return 0;
  const mad = median(gaps.map((g) => Math.abs(g - mid))) ?? 0;
  return Math.max(0, 1 - mad / mid) * (gaps.length / (gaps.length + 1));
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = map.get(k);
    if (group) group.push(row);
    else map.set(k, [row]);
  }
  return map;
}

export function predictPurchases(
  rows: PurchaseRow[],
  opts: PredictionOptions = {},
): PurchasePrediction[] {
  const { method = 'median', alpha = 0.3, minDays = 3, maxRatio = Infinity } = opts;
  const today = dayKey(opts.today ?? new Date());
  const out: PurchasePrediction[] = [];

  for (const [name, group] of groupBy(rows, (r) => r.name)) {
    const days = [...new Set(group.map((r) => r.day))].sort();
    if (days.length < Math.max(2, minDays)) continue;
    const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d));
    const gapDays = (method === 'ewma' ? ewma(gaps, alpha) : median(gaps))!;
    const last = days[days.length - 1];
    const ratio = Math.max(0, daysBetween(last, today)) / gapDays;
    if (ratio > maxRatio) continue;
    out.push({
      name,
      displayName: group[0].displayName,
      purchaseDays: days.length,
      gapDays,
      lastBoughtDay: last,
      dueDay: addDays(last, Math.round(gapDays)),
      ratio,
      confidence: gapConfidence(gaps),
      runningLow: ratio >= RUNNING_LOW_RATIO,
    });
  }

  out.sort((a, b) => b.ratio - a.ratio || b.confidence - a.confidence);
  return out.slice(0, opts.limit ?? out.length);
}

/** Quantity-weighted unit price of priced lines; null if there are none. */
function averagePrice(rows: PurchaseRow[]): number | null {
  let cents = 0;
  let qty = 0;
  for (const r of rows) {
    if (r.unitPriceCents == null || r.unitPriceCents <= 0) continue;
    cents += r.unitPriceCents * r.qty;
    qty += r.qty;
  }
  return qty > 0 ? Math.round(cents / qty) : null;
}

/** One point per receipt, oldest first. `rows` must belong to a single item. */
export function priceHistory(rows: PurchaseRow[]): PricePoint[] {
  return [...groupBy(rows, (r) => String(r.receiptId)).values()]
    .sort((a, b) => a[0].time - b[0].time)
    .flatMap((lines) => {
      const unitPriceCents = averagePrice(lines);
      if (unitPriceCents == null) return [];
      return [{ boughtAt: lines[0].boughtAt, store: lines[0].store, unitPriceCents }];
    });
}

function monthsBefore(today: Date, months: number): string {
  const y = today.getFullYear();
  const m = today.getMonth() - months;
  // Clamp to the target month's length (31 March - 1 month = end of February).
  const lastDate = new Date(y, m + 1, 0).getDate();
  return dayKey(new Date(y, m, Math.min(today.getDate(), lastDate)));
}

/**
 * First vs last price of each item over the period, compared within one store so that
 * price differences between chains don't count as inflation.
 */
export function personalInflation(
  rows: PurchaseRow[],
  months: number,
  today: Date = new Date(),
): PersonalInflation {
  const from = monthsBefore(today, months);
  const to = dayKey(today);
  const priced = rows.filter(
    (r) => r.unitPriceCents != null && r.unitPriceCents > 0 && r.day >= from && r.day <= to,
  );
  const items: InflationItem[] = [];

  for (const group of groupBy(priced, (r) => `${r.store}\n${r.name}`).values()) {
    const byDay = [...groupBy(group, (r) => r.day).entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    if (byDay.length < 2) continue;
    const first = averagePrice(byDay[0][1])!;
    const last = averagePrice(byDay[byDay.length - 1][1])!;
    items.push({
      name: group[0].name,
      displayName: group[0].displayName,
      store: group[0].store,
      firstPriceCents: first,
      lastPriceCents: last,
      change: last / first - 1,
      spendCents: Math.round(group.reduce((sum, r) => sum + r.unitPriceCents! * r.qty, 0)),
    });
  }

  items.sort((a, b) => b.spendCents - a.spendCents);
  return {
    months,
    change: weightedMedian(items.map((i) => ({ value: i.change, weight: i.spendCents }))),
    itemCount: items.length,
    items,
  };
}

/** Current month plus the `months - 1` before it, oldest first. Empty months are omitted. */
export function monthlySpend(
  receipts: ReceiptSpendRow[],
  months: number,
  today: Date = new Date(),
): MonthlySpend[] {
  if (months < 1) return [];
  const from = dayKey(new Date(today.getFullYear(), today.getMonth() - months + 1, 1)).slice(0, 7);
  const to = dayKey(today).slice(0, 7);
  const map = new Map<string, MonthlySpend>();

  for (const r of receipts) {
    const month = parseBoughtAt(r.boughtAt)?.day.slice(0, 7);
    if (!month || month < from || month > to) continue;
    const key = `${month} ${r.store}`;
    let acc = map.get(key);
    if (!acc) {
      acc = { month, store: r.store, totalCents: 0, receipts: 0 };
      map.set(key, acc);
    }
    acc.totalCents += r.totalCents ?? 0;
    acc.receipts += 1;
  }

  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
}

/** Most frequently bought items of the last `days` days, with last known price per store. */
export function usualBasket(
  rows: PurchaseRow[],
  limit: number,
  today: Date = new Date(),
  days = 90,
): BasketItem[] {
  const to = dayKey(today);
  const from = addDays(to, -days);
  const out: BasketItem[] = [];

  for (const [name, group] of groupBy(rows, (r) => r.name)) {
    const recent = group.filter((r) => r.day >= from && r.day <= to);
    if (!recent.length) continue;
    const perReceipt = [...groupBy(recent, (r) => String(r.receiptId)).values()].map((lines) =>
      lines.reduce((sum, r) => sum + r.qty, 0),
    );
    // Prices come from the whole history: an old price beats none.
    const lastPrice: BasketItem['lastPrice'] = { silpo: null, atb: null };
    for (const r of [...group].sort((a, b) => a.time - b.time)) {
      if (r.unitPriceCents != null && r.unitPriceCents > 0) {
        lastPrice[r.store] = { unitPriceCents: r.unitPriceCents, day: r.day };
      }
    }
    out.push({
      name,
      displayName: recent[0].displayName,
      purchases: perReceipt.length,
      typicalQty: median(perReceipt)!,
      lastPrice,
    });
  }

  out.sort((a, b) => b.purchases - a.purchases || a.name.localeCompare(b.name));
  return out.slice(0, Math.max(0, limit));
}
