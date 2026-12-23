/** «Сповістити, коли ціна ≤ X»: pure evaluation against the latest sale matches. */
import { t } from '../i18n/uk';
import { formatMoneyUah } from '../util/units';
import { itemKeyForMatch, type MatchLike } from './diff';

export type PriceAlert = {
  /** alertKeyForMatch of the item (older alerts: itemKeyForMatch). */
  key: string;
  name: string;
  thresholdCents: number;
  /** False after firing, until the price goes back above the threshold. */
  armed: boolean;
};

export type FiredAlert = { alert: PriceAlert; store: 'silpo' | 'atb'; cents: number };

export const PRICE_ALERT_TITLE = 'Ціна знизилась';

function bestPrice(m: MatchLike): { store: 'silpo' | 'atb'; cents: number } | null {
  const offers = (
    [
      ['silpo', m.silpoPriceCents],
      ['atb', m.atbPriceCents],
    ] as const
  ).filter((o): o is ['silpo' | 'atb', number] => o[1] != null && o[1] > 0);
  if (!offers.length) return null;
  const [store, cents] = offers.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { store, cents };
}

/** Key for a new alert: the receipt item, so it survives the matched product changing. */
export function alertKeyForMatch(m: MatchLike): string {
  return m.itemNorm ? `norm:${m.itemNorm}` : itemKeyForMatch(m);
}

/** The key of this item's saved alert (new or older key), or the key a new alert gets. */
export function alertKeyIn(m: MatchLike, keys: ReadonlySet<string>): string {
  const key = alertKeyForMatch(m);
  if (keys.has(key)) return key;
  return keys.has(itemKeyForMatch(m)) ? itemKeyForMatch(m) : key;
}

/**
 * `complete`: the matches come from a build where no store failed, so an item missing from them
 * is not on sale anywhere — its alert re-arms for the next drop.
 */
export function evaluatePriceAlerts(
  alerts: PriceAlert[],
  matches: MatchLike[],
  opts: { complete?: boolean } = {},
): { fired: FiredAlert[]; next: PriceAlert[] } {
  const byKey = new Map<string, MatchLike>();
  for (const m of matches) {
    byKey.set(alertKeyForMatch(m), m);
    if (!byKey.has(itemKeyForMatch(m))) byKey.set(itemKeyForMatch(m), m);
  }
  const fired: FiredAlert[] = [];
  const next = alerts.map((a) => {
    const m = byKey.get(a.key);
    if (!m) return opts.complete && !a.armed ? { ...a, armed: true } : a;
    const best = bestPrice(m);
    if (!best) return a;
    if (best.cents > a.thresholdCents) return a.armed ? a : { ...a, armed: true };
    if (!a.armed) return a;
    fired.push({ alert: a, ...best });
    return { ...a, armed: false };
  });
  return { fired, next };
}

/** Evaluates, notifies, and returns the states to save; an alert whose notification failed stays armed. */
export async function applyPriceAlerts(
  alerts: PriceAlert[],
  matches: MatchLike[],
  complete: boolean,
  present: (title: string, body: string) => Promise<boolean>,
): Promise<PriceAlert[]> {
  const { fired, next } = evaluatePriceAlerts(alerts, matches, { complete });
  const unsent = new Set<string>();
  for (const f of fired) {
    if (!(await present(PRICE_ALERT_TITLE, alertBody(f)))) unsent.add(f.alert.key);
  }
  return next.map((a) => (unsent.has(a.key) ? { ...a, armed: true } : a));
}

export function alertBody(f: FiredAlert): string {
  return `${f.alert.name}: ${formatMoneyUah(f.cents)} в ${t.stores[f.store]} (ваш поріг ${formatMoneyUah(f.alert.thresholdCents)})`;
}

/** User input «289,90» / «300» / «12.5 ₴» → cents; null for junk or ≤ 0. */
export function parseThreshold(text: string): number | null {
  const m = text.replace(/[₴\s]/g, '').replace(',', '.').match(/^\d+(\.\d{1,2})?$/);
  if (!m) return null;
  const cents = Math.round(Number(m[0]) * 100);
  return cents > 0 ? cents : null;
}
