/**
 * Shopping list = running-low predictions + manual items, shaped by stored user actions.
 * Pure: the screen loads predictions, the local sale snapshot and shopping_items, then calls this.
 */
import {
  addDays,
  daysBetween,
  dayKey,
  RUNNING_LOW_RATIO,
  type PurchasePrediction,
} from '../db/insightsMath';
import { ts } from '../i18n/shopping';
import type { SaleSnapshotRow } from '../notifications/types';
import { t } from '../i18n/uk';
import { normalizeItemName } from '../util/itemName';
import { formatMoneyUah } from '../util/units';
import type { Picked } from './picked';

export type ShoppingSource = 'auto' | 'manual';

export type ShoppingState = {
  normName: string;
  displayName: string;
  source: ShoppingSource;
  /** ISO timestamp of the tick; null = not ticked. */
  checkedAt: string | null;
  /** 'YYYY-MM-DD': hidden while today < this day. */
  snoozedUntil: string | null;
  /** Set when the item was picked from a shop's catalog. */
  picked: Picked | null;
};

export type SaleBadge = { store: 'silpo' | 'atb'; cents: number | null };

export type ShoppingRow = {
  key: string;
  normName: string;
  title: string;
  source: ShoppingSource;
  subtitle: string | null;
  sales: SaleBadge[];
  checked: boolean;
  /** Usual purchase gap (auto rows), used to snooze until the next expected purchase. */
  gapDays: number | null;
};

export type ShoppingFilter = 'all' | 'silpo' | 'atb';

/** A ticked auto item stays in «У кошику» this many days (receipt may sync later). */
const BASKET_DAYS = 2;

function pickedText(p: Picked): string {
  const price = p.cents != null ? `${formatMoneyUah(p.cents)}${p.perKg ? ts.perKg : ''}` : null;
  return ts.picked(t.stores[p.store], price, p.day);
}

function saleIndex(sales: SaleSnapshotRow[]): Map<string, SaleBadge[]> {
  const out = new Map<string, SaleBadge[]>();
  for (const s of sales) {
    const key = normalizeItemName(s.name);
    if (!key || out.has(key)) continue;
    const badges: SaleBadge[] = [];
    if (s.silpoSaleCents != null) badges.push({ store: 'silpo', cents: s.silpoSaleCents });
    if (s.atbSaleCents != null) badges.push({ store: 'atb', cents: s.atbSaleCents });
    if (badges.length) out.set(key, badges);
  }
  return out;
}

export function buildShoppingList(input: {
  predictions: PurchasePrediction[];
  sales: SaleSnapshotRow[];
  state: ShoppingState[];
  now: Date;
  filter: ShoppingFilter;
}): { toBuy: ShoppingRow[]; inBasket: ShoppingRow[]; hidden: ShoppingRow[] } {
  const today = dayKey(input.now);
  const sales = saleIndex(input.sales);
  const autoState = new Map(
    input.state.filter((s) => s.source === 'auto').map((s) => [s.normName, s] as const),
  );
  const toBuy: ShoppingRow[] = [];
  const inBasket: ShoppingRow[] = [];
  /** «Не потрібно» rows, so they can be brought back before their day comes. */
  const hidden: ShoppingRow[] = [];
  /** Row key → shop whose catalog the item was picked from. */
  const pickedIn = new Map<string, Picked['store']>();
  // Every running-low name covers its manual twin, whether the auto row is to buy, in the basket,
  // snoozed or hidden after a tick — otherwise ticking the auto row would surface the twin unticked.
  const coveredByAuto = new Set(input.predictions.filter((p) => p.runningLow).map((p) => p.name));

  for (const p of input.predictions) {
    if (!p.runningLow) continue;
    const st = autoState.get(p.name);
    const row: ShoppingRow = {
      key: `auto:${p.name}`,
      normName: p.name,
      title: p.displayName,
      source: 'auto',
      subtitle: ts.usual(p.gapDays, p.lastBoughtDay),
      sales: sales.get(p.name) ?? [],
      checked: false,
      gapDays: p.gapDays,
    };
    if (st?.snoozedUntil && st.snoozedUntil > today) {
      hidden.push({ ...row, subtitle: ts.hiddenUntil(st.snoozedUntil) });
      continue;
    }
    if (st?.checkedAt) {
      const tickDay = dayKey(new Date(st.checkedAt));
      if (daysBetween(tickDay, today) < BASKET_DAYS) {
        inBasket.push({ ...row, checked: true });
        continue;
      }
      // Treat the tick as a purchase: back once it would be running low again.
      if (today < addDays(tickDay, Math.round(p.gapDays * RUNNING_LOW_RATIO))) continue;
    }
    toBuy.push(row);
  }

  for (const s of input.state) {
    if (s.source !== 'manual') continue;
    if (coveredByAuto.has(s.normName)) continue;
    if (s.picked) pickedIn.set(`manual:${s.normName}`, s.picked.store);
    const row: ShoppingRow = {
      key: `manual:${s.normName}`,
      normName: s.normName,
      title: s.displayName,
      source: 'manual',
      subtitle: s.picked ? pickedText(s.picked) : null,
      sales: sales.get(s.normName) ?? [],
      checked: Boolean(s.checkedAt),
      gapDays: null,
    };
    (row.checked ? inBasket : toBuy).push(row);
  }

  const filter = input.filter;
  // Typed items fit any shop; one picked in the other shop's catalog doesn't.
  const keep = (r: ShoppingRow) =>
    filter === 'all' ||
    (r.source === 'manual' && (pickedIn.get(r.key) ?? filter) === filter) ||
    r.sales.some((b) => b.store === filter);
  const only = (rows: ShoppingRow[]) =>
    rows
      .filter(keep)
      .map((r) => (filter === 'all' ? r : { ...r, sales: r.sales.filter((b) => b.store === filter) }));
  return { toBuy: only(toBuy), inBasket: only(inBasket), hidden };
}
