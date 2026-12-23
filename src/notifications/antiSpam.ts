export const MAX_IMMEDIATE_PER_DAY = 3;
const DIGEST_FROM_MINUTES = 8 * 60 + 30;
const DIGEST_TO_MINUTES = 10 * 60 + 30;

/** Local calendar day, YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function canSendImmediate(
  count: number,
  countDate: string | null,
  today: string,
): { ok: boolean; nextCount: number; nextDate: string } {
  const effective = countDate === today ? count : 0;
  if (effective >= MAX_IMMEDIATE_PER_DAY) {
    return { ok: false, nextCount: effective, nextDate: today };
  }
  return { ok: true, nextCount: effective + 1, nextDate: today };
}

export function shouldSendDigest(opts: {
  enabled: boolean;
  now: Date;
  lastDigestDate: string | null;
  onSaleCount: number;
}): boolean {
  if (!opts.enabled || opts.onSaleCount <= 0) return false;
  if (opts.lastDigestDate === localToday(opts.now)) return false;
  const minutes = opts.now.getHours() * 60 + opts.now.getMinutes();
  return minutes >= DIGEST_FROM_MINUTES && minutes <= DIGEST_TO_MINUTES;
}
