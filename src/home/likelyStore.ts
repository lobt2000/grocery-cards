/** Which loyalty card to show first, from when you usually shop. Pure. */
import type { TillStore } from '../util/tillSymbol';

export type ReceiptTime = { store: TillStore; /** epoch ms */ time: number };

const WINDOW_DAYS = 90;
const NEAR_HOURS = 2;
/** The other store must lead by this factor to move above the default (Silpo). */
const LEAD = 1.5;

const hoursOf = (d: Date) => d.getHours() + d.getMinutes() / 60;

export function storeScores(receipts: ReceiptTime[], now: Date): Record<TillStore, number> {
  const scores: Record<TillStore, number> = { silpo: 0, atb: 0 };
  const nowMs = now.getTime();
  const nowHour = hoursOf(now);
  for (const r of receipts) {
    const age = nowMs - r.time;
    if (age < 0 || age > WINDOW_DAYS * 86_400_000) continue;
    const d = new Date(r.time);
    const diff = Math.abs(hoursOf(d) - nowHour);
    const hourGap = Math.min(diff, 24 - diff);
    scores[r.store] += (d.getDay() === now.getDay() ? 2 : 1) * (hourGap <= NEAR_HOURS ? 2 : 1);
  }
  return scores;
}

export function likelyFirstStore(receipts: ReceiptTime[], now: Date): TillStore {
  const s = storeScores(receipts, now);
  return s.atb > 0 && s.atb >= LEAD * s.silpo ? 'atb' : 'silpo';
}
