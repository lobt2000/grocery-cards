import { syncAllReceipts } from '../sync/receipts';
import { buildSaleMatches } from '../sync/saleMatches';
import { runCycle, type CycleDeps, type CycleOptions, type SaleNotifyResult } from './cycle';
import { getNotifyPermissionGranted } from './permissions';
import { presentDigest, presentImmediate } from './presenter';
import { getNotifySettings } from './settings';
import { loadMeta, loadSnapshot, replaceSnapshot, saveMeta } from './snapshotStore';

export type { CycleOptions, SaleNotifyResult } from './cycle';

const deps: CycleDeps = {
  now: () => new Date(),
  getSettings: getNotifySettings,
  getPermissionGranted: getNotifyPermissionGranted,
  // buildSaleMatches rebuilds item stats itself.
  syncReceipts: () => syncAllReceipts({ rebuildStats: false }),
  buildMatches: async () => {
    const built = await buildSaleMatches();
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
  const run = queue.then(() => runCycle(deps, opts));
  queue = run.catch(() => {});
  return run;
}
