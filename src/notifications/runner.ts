import { syncAllReceipts } from '../sync/receipts';
import { buildSaleMatches } from '../sync/saleMatches';
import { runCycle, type CycleDeps, type CycleOptions, type SaleNotifyResult } from './cycle';
import type { MatchLike } from './diff';
import { loadPriceAlerts, saveArmedStates } from './priceAlertStore';
import { alertBody, evaluatePriceAlerts, PRICE_ALERT_TITLE } from './priceAlerts';
import { getNotifyPermissionGranted } from './permissions';
import { presentDigest, presentImmediate, presentText } from './presenter';
import { getNotifySettings } from './settings';
import { loadMeta, loadSnapshot, replaceSnapshot, saveMeta } from './snapshotStore';

export type { CycleOptions, SaleNotifyResult } from './cycle';

/** Matches built during the current run (reused for price alerts). */
let lastBuilt: MatchLike[] | null = null;

const deps: CycleDeps = {
  now: () => new Date(),
  getSettings: getNotifySettings,
  getPermissionGranted: getNotifyPermissionGranted,
  // buildSaleMatches rebuilds item stats itself.
  syncReceipts: () => syncAllReceipts({ rebuildStats: false }),
  buildMatches: async () => {
    const built = await buildSaleMatches();
    lastBuilt = built.matches;
    return { matches: built.matches, failedStores: built.failedStores };
  },
  loadSnapshot,
  replaceSnapshot,
  loadMeta,
  saveMeta,
  presentImmediate,
  presentDigest,
};

let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs are serialized: overlapping callers (home sync, Proposals scan, background
 * task) would otherwise diff the same snapshot and notify twice.
 * Rejects only on storage / permission API errors.
 */
export function runSaleNotifyCycle(opts?: CycleOptions): Promise<SaleNotifyResult> {
  const run = queue.then(async () => {
    lastBuilt = opts?.matches ?? null;
    const result = await runCycle(deps, opts);
    await checkPriceAlerts(lastBuilt);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

/**
 * «Сповістити, коли ціна ≤ X». Reuses this run's matches; builds them itself only when the sale
 * notifications are off (the cycle then skipped the build). Never throws.
 */
async function checkPriceAlerts(matches: MatchLike[] | null): Promise<void> {
  try {
    const alerts = await loadPriceAlerts();
    if (!alerts.length || !(await getNotifyPermissionGranted())) return;
    const list = matches ?? (await buildSaleMatches()).matches;
    const { fired, next } = evaluatePriceAlerts(alerts, list);
    for (const f of fired) await presentText(PRICE_ALERT_TITLE, alertBody(f));
    await saveArmedStates(next);
  } catch (e) {
    console.warn('[price-alert] check failed', e);
  }
}
