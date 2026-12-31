/** «Підсумок місяця» notification text. Pure: data is loaded by monthlyRunner.ts. */
import { plural } from '../components/insights/math';
import type { MonthlySpend, PurchaseRow } from '../db/insightsMath';

const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
/** Genitive, for «до листопада». */
const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

export const MONTHLY_TITLE = 'Підсумок місяця';

const monthKey = (y: number, m0: number) => {
  const d = new Date(y, m0, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** 'YYYY-MM' of the month before `now`. */
export function previousMonthKey(now: Date): string {
  return monthKey(now.getFullYear(), now.getMonth() - 1);
}

/** «8 450 ₴»: whole hryvnias, space-grouped thousands. */
export function formatHryvnias(cents: number): string {
  const uah = Math.round(cents / 100);
  return `${String(uah).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`;
}

/** Receipt names are long («МОЛОКО ФЕРМА 2,5% 900Г»): keep the first three words, lowercased. */
const shortName = (displayName: string) => displayName.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 3).join(' ');

/** Items with the highest spend in `month` ('YYYY-MM'). */
export function topItemsForMonth(rows: PurchaseRow[], month: string, n: number): string[] {
  const spent = new Map<string, { cents: number; display: string }>();
  for (const r of rows) {
    if (!r.day.startsWith(month) || r.unitPriceCents == null || r.unitPriceCents <= 0) continue;
    const acc = spent.get(r.name) ?? { cents: 0, display: r.displayName };
    acc.cents += r.unitPriceCents * r.qty;
    spent.set(r.name, acc);
  }
  return [...spent.values()]
    .sort((a, b) => b.cents - a.cents)
    .slice(0, n)
    .map((v) => shortName(v.display));
}

/**
 * Summary of the month before `now`, or null when it was already sent or had no receipts.
 * «Грудень: 8 450 ₴ · 23 чеки · +6 % до листопада · найбільше: молоко, кава, сир»
 */
export function buildMonthlySummary(input: {
  spend: MonthlySpend[];
  topItems: string[];
  now: Date;
  lastSentMonth: string | null;
}): { month: string; title: string; body: string } | null {
  const { now } = input;
  const month = previousMonthKey(now);
  if (input.lastSentMonth === month) return null;
  const before = monthKey(now.getFullYear(), now.getMonth() - 2);
  const sum = (m: string) =>
    input.spend
      .filter((s) => s.month === m)
      .reduce((acc, s) => ({ cents: acc.cents + s.totalCents, receipts: acc.receipts + s.receipts }), { cents: 0, receipts: 0 });
  const cur = sum(month);
  if (cur.receipts === 0) return null;
  const prev = sum(before);

  const m0 = Number(month.slice(5, 7)) - 1;
  const parts = [
    `${MONTHS[m0]}: ${formatHryvnias(cur.cents)}`,
    `${cur.receipts} ${plural(cur.receipts, 'чек', 'чеки', 'чеків')}`,
  ];
  if (prev.cents > 0) {
    const pct = Math.round((cur.cents / prev.cents - 1) * 100);
    parts.push(`${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct)} % до ${MONTHS_GEN[(m0 + 11) % 12]}`);
  }
  if (input.topItems.length) parts.push(`найбільше: ${input.topItems.join(', ')}`);
  return { month, title: MONTHLY_TITLE, body: parts.join(' · ') };
}

export type MonthlyDeps = {
  /** Toggle on and notification permission granted. */
  enabled: () => Promise<boolean>;
  getLastSent: () => Promise<string | null>;
  setLastSent: (month: string) => Promise<void>;
  /** Last month's late receipts. False (or a throw) when a logged-in store could not be loaded. */
  syncReceipts: () => Promise<boolean>;
  getSpend: () => Promise<MonthlySpend[]>;
  getRows: () => Promise<PurchaseRow[]>;
  present: (title: string, body: string) => Promise<boolean>;
};

/** Not at midnight: people sleep, and the shops still publish the last day's receipts. */
const SEND_FROM_HOUR = 9;
/** Until this day a failed receipt sync postpones the summary; later it uses what is stored. */
const WAIT_UNTIL_DAY = 3;

/** Sends last month's summary once. Returns whether it was shown. */
export async function runMonthlySummaryWith(d: MonthlyDeps, now: Date): Promise<boolean> {
  if (!(await d.enabled())) return false;
  const month = previousMonthKey(now);
  const lastSentMonth = await d.getLastSent();
  if (lastSentMonth == null) {
    // First run after install/update: start with the next month instead of reporting an old one.
    await d.setLastSent(month);
    return false;
  }
  if (lastSentMonth === month) return false;
  if (now.getDate() === 1 && now.getHours() < SEND_FROM_HOUR) return false;
  let synced = false;
  try {
    synced = await d.syncReceipts();
  } catch (e) {
    console.warn('[monthly] receipt sync failed', e);
  }
  const waiting = now.getDate() <= WAIT_UNTIL_DAY;
  if (!synced && waiting) return false; // an incomplete total would never be corrected
  const spend = await d.getSpend();
  const probe = buildMonthlySummary({ spend, topItems: [], now, lastSentMonth });
  if (!probe) {
    // No receipts last month: stop asking (each try is a full sync).
    if (!waiting) await d.setLastSent(month);
    return false;
  }
  const topItems = topItemsForMonth(await d.getRows(), probe.month, 3);
  const summary = buildMonthlySummary({ spend, topItems, now, lastSentMonth })!;
  if (!(await d.present(summary.title, summary.body))) return false;
  await d.setLastSent(summary.month);
  return true;
}
