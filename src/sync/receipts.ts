import { getAtbBearer } from '../atb/auth';
import { syncAtbReceipts } from '../atb/receipts';
import { rebuildItemStats } from '../db/frequency';
import { t } from '../i18n/uk';
import { syncSilpoOfflineOrders } from '../silpo/mcpClient';
import { secrets } from '../storage/secrets';
import { singleFlight } from '../util/singleFlight';

export type ReceiptSyncResult = {
  notes: string[];
  silpoInserted: number;
  atbInserted: number;
  atbUpdated: number;
  atbFetched: number;
  statsCount: number;
  /** Logged-in stores whose receipts could not be loaded (fully) this time. */
  failed: ('silpo' | 'atb')[];
};

/**
 * Run Silpo + ATB receipt sync in parallel, then rebuild often-buy stats.
 * Concurrent callers share the same network sync and the same rebuild.
 */
export async function syncAllReceipts(opts?: {
  rebuildStats?: boolean;
}): Promise<ReceiptSyncResult> {
  const fetched = await singleFlight('sync-receipts', fetchAllReceipts);
  const notes = [...fetched.notes];

  let statsCount = 0;
  if (opts?.rebuildStats !== false) {
    try {
      statsCount = await rebuildItemStats();
      notes.push(t.sync.oftenBuy(statsCount));
    } catch (e) {
      // non-fatal
      console.warn('item stats rebuild failed', e);
    }
  }

  return { ...fetched, notes, statsCount };
}

async function fetchAllReceipts(): Promise<Omit<ReceiptSyncResult, 'statsCount'>> {
  const notes: string[] = [];
  const failed: ('silpo' | 'atb')[] = [];
  let silpoInserted = 0;
  let atbInserted = 0;
  let atbUpdated = 0;
  let atbFetched = 0;

  const silpoToken = await secrets.getSilpoAccessToken();
  const atbBearer = await getAtbBearer();

  const jobs: Promise<void>[] = [];

  if (silpoToken) {
    jobs.push(
      (async () => {
        try {
          const r = await syncSilpoOfflineOrders();
          silpoInserted = r.inserted;
          notes.push(r.offlineFailed ? t.sync.silpoPartial(r.inserted) : t.sync.silpoInserted(r.inserted));
          if (r.offlineFailed) failed.push('silpo');
        } catch (e) {
          failed.push('silpo');
          notes.push(t.sync.silpoErr(e instanceof Error ? e.message : String(e)));
        }
      })(),
    );
  } else {
    notes.push(t.sync.silpoNotLogged);
  }

  if (atbBearer) {
    jobs.push(
      (async () => {
        try {
          const r = await syncAtbReceipts();
          atbInserted = r.inserted;
          atbUpdated = r.updated;
          atbFetched = r.fetched;
          notes.push(t.sync.atbLine(r.inserted, r.updated, r.fetched));
        } catch (e) {
          failed.push('atb');
          notes.push(t.sync.atbErr(e instanceof Error ? e.message : String(e)));
        }
      })(),
    );
  } else {
    notes.push(t.sync.atbNotLogged);
  }

  await Promise.all(jobs);

  return { notes, silpoInserted, atbInserted, atbUpdated, atbFetched, failed };
}

/**
 * For direct per-store syncs (setup screens): Proposals reads `item_stats`, so rebuild it in the
 * background when receipts changed. The rebuild is single-flight, so this never piles up.
 */
export function afterStoreSync<T extends { inserted: number; updated?: number }>(result: T): T {
  if (result.inserted > 0 || (result.updated ?? 0) > 0) {
    rebuildItemStats().catch(() => {});
  }
  return result;
}
