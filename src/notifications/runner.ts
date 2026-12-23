import { syncAllReceipts } from '../sync/receipts';
import { buildSaleMatches } from '../sync/saleMatches';
import { runCycle, type CycleDeps, type CycleOptions, type SaleNotifyResult } from './cycle';
import type { MatchLike } from './diff';
import { loadPriceAlerts, saveArmedStates } from './priceAlertStore';
import { applyPriceAlerts } from './priceAlerts';
import { getNotifyPermissionGranted } from './permissions';
import { presentDigest, presentImmediate, presentText } from './presenter';
import { getNotifySettings } from './settings';
import { loadMeta, loadSnapshot, replaceSnapshot, saveMeta } from './snapshotStore';

export type { CycleOptions, SaleNotifyResult } from './cycle';

/** Matches built during the current run (reused for price alerts). */
let lastBuilt: { matches: MatchLike[]; complete: boolean } | null = null;

const deps: CycleDeps = {
  now: () => new Date(),
  getSettings: getNotifySettings,
  getPermissionGranted: getNotifyPermissionGranted,
  // buildSaleMatches rebuilds item stats itself.
  syncReceipts: () => syncAllReceipts({ rebuildStats: false }),
  buildMatches: async () => {
    const built = await buildSaleMatches();
    lastBuilt = { matches: built.matches, complete: built.failedStores.length === 0 };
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
    // Matches handed in by a caller don't say whether a store failed: treat them as incomplete.
    lastBuilt = opts?.matches ? { matches: opts.matches, complete: false } : null;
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
async function checkPriceAlerts(
  built: { matches: MatchLike[]; complete: boolean } | null,
): Promise<void> {
  try {
    const alerts = await loadPriceAlerts();
    if (!alerts.length || !(await getNotifyPermissionGranted())) return;
    let run = built;
    if (!run) {
      const b = await buildSaleMatches();
      run = { matches: b.matches, complete: b.failedStores.length === 0 };
    }
    await saveArmedStates(await applyPriceAlerts(alerts, run.matches, run.complete, presentText));
  } catch (e) {
    console.warn('[price-alert] check failed', e);
  }
}
