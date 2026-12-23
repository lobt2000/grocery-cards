/** «Сповістити, коли ціна ≤ X»: pure evaluation against the latest sale matches. */
import { t } from '../i18n/uk';
import { formatMoneyUah } from '../util/units';
import { itemKeyForMatch, type MatchLike } from './diff';

export type PriceAlert = {
  /** itemKeyForMatch of the item. */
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

export function evaluatePriceAlerts(
  alerts: PriceAlert[],
  matches: MatchLike[],
): { fired: FiredAlert[]; next: PriceAlert[] } {
  const byKey = new Map(matches.map((m) => [itemKeyForMatch(m), m] as const));
  const fired: FiredAlert[] = [];
  const next = alerts.map((a) => {
    const m = byKey.get(a.key);
    const best = m ? bestPrice(m) : null;
    if (!best) return a;
    if (best.cents > a.thresholdCents) return a.armed ? a : { ...a, armed: true };
    if (!a.armed) return a;
    fired.push({ alert: a, ...best });
    return { ...a, armed: false };
  });
  return { fired, next };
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
